# Build from the repository root:
#   docker build -f services/risk-training/Dockerfile .
FROM python:3.12-slim

# OpenMP runtime needed by LightGBM.
RUN apt-get update && apt-get install -y --no-install-recommends libgomp1 && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY services/risk-training/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY services/risk-training/train.py .

RUN useradd --uid 1001 job
USER 1001

# Hard stop, in case the job hangs where its own 20 minute limit cannot interrupt it.
CMD ["timeout", "--signal=KILL", "25m", "python", "train.py"]
