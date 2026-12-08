# Build context: repo root. docker build -f services/ml-api/Dockerfile .
# Keep it small: no torch/transformers, the target is under 512 MB RAM (Render free).
FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 PIP_DISABLE_PIP_VERSION_CHECK=1
WORKDIR /srv
COPY services/ml-api/pyproject.toml ./
COPY services/ml-api/app app
COPY services/ml-api/knowledge knowledge
COPY services/ml-api/prompts prompts
COPY data-science/datasets/intent_v1.csv data-science/datasets/sentiment_v1.csv data/
COPY data-science/wrangling_dan_analisis/data/model/dataset_model_order.csv data/eta_orders.csv
# The intent, sentiment and ETA models are trained here, so no binary artifact is committed or downloaded.
RUN pip install . \
  && python -m app.train --data data/intent_v1.csv --out models \
  && python -m app.eta --data data/eta_orders.csv --out models \
  && python -m app.sentiment --data data/sentiment_v1.csv --out models \
  && useradd --system --no-create-home mlapi
USER mlapi
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD python -c "import os,urllib.request; urllib.request.urlopen('http://localhost:%s/health' % os.environ.get('PORT','8000'), timeout=4)"
CMD ["sh", "-c", "exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000}"]
