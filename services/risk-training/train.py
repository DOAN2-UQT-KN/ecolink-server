"""Train the dumpsite risk model for one training run and post the result to the API.

Env: API_URL, RUN_ID, TRAINING_API_KEY.
"""
import hashlib
import itertools
import json
import os
import signal
import sys
import urllib.error
import urllib.request
import warnings

import lightgbm as lgb
import numpy as np
from sklearn.ensemble import AdaBoostClassifier, RandomForestClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import roc_auc_score
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.svm import SVC
from sklearn.tree import DecisionTreeClassifier
from xgboost import XGBClassifier

warnings.filterwarnings("ignore")
SEED = 42
N_SEEDS = 10
MAX_SECONDS = 20 * 60  # the API gives up on a run after 30 minutes


def families():
    """Model name -> (builder, parameter space)."""
    return {
        "logistic": (
            lambda C: make_pipeline(StandardScaler(), LogisticRegression(C=C, max_iter=2000)),
            {"C": [0.01, 0.05, 0.3, 1.0, 10.0]}),
        "mot_cay": (
            lambda depth, leaf: DecisionTreeClassifier(max_depth=depth, min_samples_leaf=leaf, random_state=SEED),
            {"depth": [2, 3, 4], "leaf": [15, 30]}),
        "random_forest": (
            lambda leaf: RandomForestClassifier(n_estimators=500, min_samples_leaf=leaf, max_features="sqrt",
                                                random_state=SEED, n_jobs=-1),
            {"leaf": [5, 10, 20, 40]}),
        "lightgbm": (
            lambda leaves, n, lr, child, lam: lgb.LGBMClassifier(
                num_leaves=leaves, n_estimators=n, learning_rate=lr, min_child_samples=child, reg_lambda=lam,
                subsample=0.8, subsample_freq=1, colsample_bytree=0.8, random_state=SEED, verbose=-1),
            {"leaves": [4, 8, 15], "n": [100, 300], "lr": [0.03, 0.05], "child": [10, 25], "lam": [1.0, 10.0]}),
        "xgboost": (
            lambda depth, n, lr, lam: XGBClassifier(
                max_depth=depth, n_estimators=n, learning_rate=lr, reg_lambda=lam, min_child_weight=5,
                subsample=0.8, colsample_bytree=0.8, random_state=SEED, n_jobs=-1, verbosity=0),
            {"depth": [2, 3, 4], "n": [100, 300], "lr": [0.03, 0.05], "lam": [1.0, 10.0]}),
        "adaboost": (
            lambda n, lr: AdaBoostClassifier(n_estimators=n, learning_rate=lr, random_state=SEED),
            {"n": [50, 200], "lr": [0.1, 0.5, 1.0]}),
        "svm": (
            lambda C, gamma: make_pipeline(StandardScaler(),
                                           SVC(C=C, gamma=gamma, probability=True, random_state=SEED)),
            {"C": [0.1, 1.0, 10.0], "gamma": ["scale", 0.01]}),
    }


def grid(space):
    return [dict(zip(space, values)) for values in itertools.product(*space.values())]


def side(block, seed):
    """70/15/15 split by block: neighbouring points must not be on both sides of the split."""
    h = int(hashlib.md5(f"{seed}|{block}".encode()).hexdigest()[:8], 16) / 16 ** 8
    return "train" if h < 0.70 else ("val" if h < 0.85 else "test")


def split(y, blocks, seed):
    sides = np.array([side(b, seed) for b in blocks])
    parts = [np.flatnonzero(sides == name) for name in ("train", "val", "test")]
    for name, idx in zip(("train", "val", "test"), parts):
        if len(set(y[idx])) < 2:
            raise ValueError(f"Not enough data: the {name} split of seed {seed} does not contain both labels")
    return parts


def compare(X, y, blocks):
    """Return (best model, its best parameters, mean AUCs per model)."""
    models = families()
    val_aucs = {name: [] for name in models}  # one row per seed, one column per parameter set
    test_aucs = {name: [] for name in models}
    for seed in range(N_SEEDS):
        train, val, test = split(y, blocks, seed)
        train_val = np.concatenate([train, val])
        for name, (build, space) in models.items():
            candidates = grid(space)
            aucs = [roc_auc_score(y[val], build(**p).fit(X[train], y[train]).predict_proba(X[val])[:, 1])
                    for p in candidates]
            final = build(**candidates[int(np.argmax(aucs))]).fit(X[train_val], y[train_val])
            val_aucs[name].append(aucs)
            test_aucs[name].append(roc_auc_score(y[test], final.predict_proba(X[test])[:, 1]))
        print(f"seed {seed + 1}/{N_SEEDS} done", flush=True)

    metrics = [{"model": name,
                "auc_val": float(np.mean(np.max(val_aucs[name], axis=1))),
                "auc_test": float(np.mean(test_aucs[name]))} for name in models]
    # Chosen on val: picking on test would make the reported test AUC optimistic.
    best = max(metrics, key=lambda m: m["auc_val"])["model"]
    best_params = grid(models[best][1])[int(np.argmax(np.mean(val_aucs[best], axis=0)))]
    return best, best_params, metrics


def score_cells(model_name, params, X, y, cells):
    """Fit the chosen model on every sample and return [[cell key, risk], ...]."""
    if not cells:
        return []
    build, _ = families()[model_name]
    model = build(**params).fit(X, y)
    risks = model.predict_proba(np.array([values for _, values in cells], dtype=float))[:, 1]
    return [[key, round(float(risk), 6)] for (key, _), risk in zip(cells, risks)]


def call_api(path, body=None):
    # strip(): a secret pasted with a trailing newline is an invalid header, and Python's error would quote the key.
    request = urllib.request.Request(
        f"{os.environ['API_URL'].rstrip('/')}/api/v1/training-runs/{os.environ['RUN_ID']}/{path}",
        data=None if body is None else json.dumps(body).encode(),
        headers={"x-training-api-key": os.environ["TRAINING_API_KEY"].strip(),
                 "Content-Type": "application/json",
                 "User-Agent": "ecolink-risk-training"})
    try:
        with urllib.request.urlopen(request, timeout=120) as response:
            return json.load(response)
    except urllib.error.HTTPError as error:
        detail = error.read(300).decode(errors="replace")
        raise RuntimeError(f"{path} request failed with HTTP {error.code}: {detail}") from error


def run():
    data = call_api("data")["data"]
    samples, cells = data["samples"], data["cells"]
    print(f"{len(samples)} samples, {len(cells)} cells, features: {', '.join(data['feature_names'])}", flush=True)
    X = np.array([s["values"] for s in samples], dtype=float)
    y = np.array([s["label"] for s in samples])

    best, params, metrics = compare(X, y, [s["block"] for s in samples])
    for m in metrics:
        print(f"{m['model']:14s} val {m['auc_val']:.3f}  test {m['auc_test']:.3f}")
    params_text = ", ".join(f"{k}={v}" for k, v in params.items())
    print(f"best: {best} ({params_text})", flush=True)

    call_api("result", {"best_model": best, "params": params_text, "metrics": metrics,
                        "cells": score_cells(best, params, X, y, cells)})


def give_up(*_):
    raise TimeoutError(f"Training took longer than {MAX_SECONDS // 60} minutes")


def main():
    signal.signal(signal.SIGALRM, give_up)
    signal.alarm(MAX_SECONDS)
    try:
        run()
    except Exception as error:
        message = f"{type(error).__name__}: {error}"[:500]
        print(message, file=sys.stderr)
        signal.alarm(0)
        call_api("failure", {"error": message})
        return 1
    finally:
        signal.alarm(0)
    return 0


if __name__ == "__main__":
    sys.exit(main())
