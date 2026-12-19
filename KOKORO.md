# Local Kokoro speech for SaarthiAI

Saarthi's voice feature uses a locally hosted Kokoro-FastAPI service. It does not send speech text to a hosted TTS vendor. The feature makes speech from the words provided; it does not clone a real person's voice and does not generate sound effects or music. The current change is speech-only because no Hugging Face connector was available.

## Start Kokoro

Install Docker, then start the upstream CPU image in a terminal:

```sh
docker run --rm -p 8880:8880 ghcr.io/remsky/kokoro-fastapi-cpu:latest
```

Keep it running. The first launch may need to download model files. If you have a compatible NVIDIA GPU and have installed NVIDIA Container Toolkit, consult the upstream Kokoro-FastAPI README for its GPU image and Docker flags.

## Configure Saarthi

In the same directory as `server.js`, copy `.env.example` to `.env` (or add these lines to your existing `.env`):

```dotenv
KOKORO_API_BASE_URL=http://127.0.0.1:8880/v1
KOKORO_API_KEY=
```

Restart Saarthi. The voice dropdown is at the top-left of the chat header. Type `/voice words to speak` or ask Saarthi to “make a voice saying …”. Saarthi shows an inline player and an MP3 download link. Kokoro's quality varies by voice and language; the choice is limited to model voices known by this app.

## Availability and troubleshooting

If Kokoro is not running, Saarthi keeps ordinary chat available and shows a clear setup message when speech is requested. Check `http://127.0.0.1:8880/v1/audio/voices` from the Saarthi host, verify the Docker container is running, and inspect its logs with `docker logs <container-id>`. You can point `KOKORO_API_BASE_URL` at another trusted Kokoro-FastAPI instance; set `KOKORO_API_KEY` only if that instance requires bearer authentication. Keep `.env` private and do not commit it.

See [KOKORO_SOURCES.md](KOKORO_SOURCES.md) for upstream API, model, license and voice-catalog references.
