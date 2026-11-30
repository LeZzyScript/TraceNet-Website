# TraceNet AI Service (FastAPI + DeepFace Facenet512 + spaCy) — Hugging Face Spaces (Docker SDK)
FROM python:3.11-slim

# OpenCV (used by DeepFace) needs these system libraries.
RUN apt-get update && apt-get install -y --no-install-recommends libgl1 libglib2.0-0 \
    && rm -rf /var/lib/apt/lists/*

# Spaces run the container as user 1000.
RUN useradd -m -u 1000 user
USER user
ENV HOME=/home/user \
    DEEPFACE_HOME=/home/user \
    PATH=/home/user/.local/bin:$PATH \
    PYTHONUNBUFFERED=1 \
    TF_CPP_MIN_LOG_LEVEL=2
WORKDIR /home/user/app

COPY --chown=user requirements.txt .
RUN pip install --no-cache-dir --user -r requirements.txt \
    && python -m spacy download en_core_web_md

# Download the Facenet512 weights at build time so the first scan isn't slowed by it.
RUN python -c "from deepface import DeepFace; DeepFace.build_model('Facenet512')"

COPY --chown=user main.py .

EXPOSE 7860
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "7860"]
