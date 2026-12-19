# NVIDIA NIM setup for SaarthiAI

Saarthi defaults to NVIDIA NIM for text chat and NVIDIA-hosted FLUX.1-dev for image creation. The API credential is read from `NVIDIA_API_KEY` at runtime; do not put the real value in source files, `.env.example`, logs, or Git. Keep it in your local `.env` (which must remain gitignored) or your hosting provider's secret/environment-variable settings, then restart the server.

```dotenv
AI_PROVIDER=nvidia
NVIDIA_API_KEY=your-private-key
NVIDIA_API_BASE_URL=https://integrate.api.nvidia.com/v1
NVIDIA_MODEL_FAST=meta/llama-3.1-8b-instruct
NVIDIA_MODEL_SMART=meta/llama-3.1-70b-instruct
NVIDIA_MODEL_CODER=qwen/qwen2.5-coder-32b-instruct
NVIDIA_MODEL_VISION=meta/llama-3.2-11b-vision-instruct
IMAGE_PROVIDER=nvidia
NVIDIA_IMAGE_ENDPOINT=https://ai.api.nvidia.com/v1/genai/black-forest-labs/flux.1-dev
CLOUDFLARE_ENABLED=false
```

The model IDs are configurable because a model may be disabled or unavailable for an individual NVIDIA account. Set `NVIDIA_MODEL_FAST`, `NVIDIA_MODEL_SMART`, `NVIDIA_MODEL_CODER`, or `NVIDIA_MODEL_VISION` to another model ID enabled for your key if necessary. The vision model must accept image inputs. The image endpoint returns JPEG image data; Saarthi decodes and stores it in the app's generated-image directory.

For image prompt personalization, Saarthi continues to pass the original description through unchanged by default. Prefix an image request with `/upgradify` to ask the configured NVIDIA chat model to enrich the prompt. Cloudflare is preserved in the project but is not called unless `CLOUDFLARE_ENABLED=true` is explicitly set. The existing local Qwen-Image 2.1 / ComfyUI bridge remains available as an alternate image provider via `IMAGE_PROVIDER=qwen-comfy`; see [QWEN_IMAGE_2_1.md](QWEN_IMAGE_2_1.md).

## Official NVIDIA references

- NVIDIA-hosted NIM chat API: [Create a chat completion](https://docs.api.nvidia.com/nim/reference/google-codegemma-7b-infer), OpenAI-compatible endpoint `https://integrate.api.nvidia.com/v1/chat/completions`.
- NVIDIA Build model references: [Llama 3.1 8B Instruct](https://build.nvidia.com/meta/llama-3.1-8b-instruct), [Qwen 2.5 Coder 32B Instruct](https://build.nvidia.com/qwen/qwen2_5-coder-32b-instruct), [Llama 3.2 11B Vision Instruct](https://build.nvidia.com/meta/llama-3.2-11b-vision-instruct).
- NVIDIA Visual Generative AI NIM: [FLUX.1-dev API Reference](https://docs.nvidia.com/nim/visual-genai/latest/api/flux.1-dev.html). Saarthi's hosted NVIDIA Build endpoint is `POST https://ai.api.nvidia.com/v1/genai/black-forest-labs/flux.1-dev`.
- NVIDIA Visual GenAI's OpenAI-compatible image API schema: [Image Generation API](https://docs.nvidia.com/nim/visual-genai/latest/api/openai-image-generation.html).
