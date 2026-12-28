import json
import os
import threading
import time
import unittest
from http.server import BaseHTTPRequestHandler, HTTPServer
from unittest import mock

import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.tree import DecisionTreeClassifier

import train

# side("69_119", seed) for seeds 0..9 in the original research code.
EXPECTED_SIDES = ["train", "train", "train", "train", "test", "train", "val", "test", "test", "test"]
FEATURES = ["f1", "f2", "f3", "f4", "f5", "f6", "f7"]


def small_families():
    return {
        "logistic": (lambda C: LogisticRegression(C=C), {"C": [0.1, 1.0]}),
        "mot_cay": (lambda depth: DecisionTreeClassifier(max_depth=depth, random_state=0), {"depth": [1, 2]}),
    }


class ColumnModel:
    """Scores a row with the value of one column; learns nothing."""

    def __init__(self, column):
        self.column = column

    def fit(self, X, y):
        return self

    def predict_proba(self, X):
        return np.column_stack([1 - X[:, self.column], X[:, self.column]])


class SplitTest(unittest.TestCase):
    def test_split_is_by_block_and_stable(self):
        blocks = [f"{i}_{i * 7}" for i in range(400) for _ in range(2)]
        y = np.array([0, 1] * 400)
        parts = train.split(y, blocks, 3)
        seen = [{blocks[i] for i in part} for part in parts]
        self.assertFalse(seen[0] & seen[1] or seen[0] & seen[2] or seen[1] & seen[2])
        self.assertEqual(sum(len(p) for p in parts), len(blocks))
        self.assertAlmostEqual(len(parts[0]) / len(blocks), 0.70, delta=0.08)
        for a, b in zip(parts, train.split(y, blocks, 3)):
            np.testing.assert_array_equal(a, b)
        # Fixed values: a change here makes new runs incomparable with old ones.
        self.assertEqual([train.side("69_119", s) for s in range(10)], EXPECTED_SIDES)


class CompareTest(unittest.TestCase):
    def test_best_model_is_chosen_on_val_not_test(self):
        blocks = [f"{i}_0" for i in range(200) for _ in range(2)]
        y = np.array([0, 1] * 200)
        _, val, test = train.split(y, blocks, 0)
        X = np.full((400, 2), 0.5)
        X[val, 0] = y[val]  # column 0 is perfect on val, useless on test
        X[test, 1] = y[test]  # column 1 is the opposite
        fake = {"good_on_test": (ColumnModel, {"column": [1]}), "good_on_val": (ColumnModel, {"column": [1, 0]})}
        with mock.patch.object(train, "families", lambda: fake), mock.patch.object(train, "N_SEEDS", 1):
            best, params, metrics = train.compare(X, y, blocks)
        self.assertEqual((best, params), ("good_on_val", {"column": 0}))
        self.assertEqual(metrics, [{"model": "good_on_test", "auc_val": 0.5, "auc_test": 1.0},
                                   {"model": "good_on_val", "auc_val": 1.0, "auc_test": 0.5}])


class EndToEndTest(unittest.TestCase):
    def run_main(self, data, families=small_families):
        posts, keys = {}, set()

        class Handler(BaseHTTPRequestHandler):
            def reply(self):
                keys.add(self.headers["x-training-api-key"])
                body = json.dumps({"success": True, "data": data}).encode()
                self.send_response(200)
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

            def do_GET(self):
                assert self.path == "/api/v1/training-runs/run-1/data"
                self.reply()

            def do_POST(self):
                posts[self.path] = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
                self.reply()

            def log_message(self, *args):
                pass

        server = HTTPServer(("127.0.0.1", 0), Handler)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        env = {"API_URL": f"http://127.0.0.1:{server.server_port}", "RUN_ID": "run-1", "TRAINING_API_KEY": "test-key\n"}
        try:
            with mock.patch.dict(os.environ, env), mock.patch.object(train, "families", families):
                code = train.main()
        finally:
            server.shutdown()
            server.server_close()
        self.assertEqual(keys, {"test-key"})
        return code, posts

    def data(self, labels):
        rng = np.random.default_rng(0)
        samples = [{"label": int(l), "block": f"{i // 2}_0", "values": (rng.normal(size=7) + l).tolist()}
                   for i, l in enumerate(labels)]
        cells = [[f"250:{i}:0", rng.normal(size=7).tolist()] for i in range(5)]
        return {"feature_names": FEATURES, "samples": samples, "cells": cells}

    def test_success_posts_result(self):
        data = self.data([0, 1] * 100)
        code, posts = self.run_main(data)
        self.assertEqual(code, 0)
        self.assertEqual(list(posts), ["/api/v1/training-runs/run-1/result"])
        result = posts["/api/v1/training-runs/run-1/result"]
        self.assertEqual(set(result), {"best_model", "params", "metrics", "cells"})
        self.assertEqual(result["best_model"], max(result["metrics"], key=lambda m: m["auc_val"])["model"])
        self.assertRegex(result["params"], r"^(C|depth)=")
        self.assertEqual([m["model"] for m in result["metrics"]], ["logistic", "mot_cay"])
        self.assertEqual([key for key, _ in result["cells"]], [key for key, _ in data["cells"]])
        self.assertTrue(all(0 <= risk <= 1 for _, risk in result["cells"]))

    def test_no_cells(self):
        code, posts = self.run_main({**self.data([0, 1] * 100), "cells": []})
        self.assertEqual(code, 0)
        self.assertEqual(posts["/api/v1/training-runs/run-1/result"]["cells"], [])

    def test_failure_is_posted(self):
        code, posts = self.run_main(self.data([1] * 50))
        self.assertEqual(code, 1)
        self.assertEqual(list(posts), ["/api/v1/training-runs/run-1/failure"])
        self.assertIn("both labels", posts["/api/v1/training-runs/run-1/failure"]["error"])

    def test_too_slow_is_posted(self):
        with mock.patch.object(train, "MAX_SECONDS", 1):
            code, posts = self.run_main(self.data([0, 1] * 100), families=lambda: time.sleep(10))
        self.assertEqual(code, 1)
        self.assertIn("TimeoutError", posts["/api/v1/training-runs/run-1/failure"]["error"])


if __name__ == "__main__":
    unittest.main()
