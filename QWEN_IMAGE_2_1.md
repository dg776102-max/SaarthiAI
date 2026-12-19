# Local Qwen-Image 2.1 with ComfyUI

Saarthi can send image prompts to a ComfyUI server running on your own computer when you explicitly select `IMAGE_PROVIDER=qwen-comfy`. NVIDIA NIM remains the default for chat and image generation. Cloudflare remains in the codebase for optional testing, but is **off by default**. Keep your NVIDIA API key in `.env` or your host's secret settings; never commit it.

## 1. Install ComfyUI and get the model files

Install or update [ComfyUI](https://www.comfy.org/download) and launch it once. The official Qwen-Image-2.1 template is available in ComfyUI's Template Library; the [official ComfyUI tutorial](https://docs.comfy.org/tutorials/image/qwen/qwen-image-2-1) also links the text-to-image workflow.

From the Saarthi project directory, run this downloader and pass the path to your ComfyUI installation:

```sh
node scripts/download-qwen-image-2.1.js /path/to/ComfyUI
```

On Windows, for example:

```powershell
node scripts/download-qwen-image-2.1.js "C:\ComfyUI"
```

It downloads the INT8 diffusion checkpoint, INT8 text encoder, and BF16 VAE from [Comfy-Org/Qwen-Image-2.1 on Hugging Face](https://huggingface.co/Comfy-Org/Qwen-Image-2.1) into `models/diffusion_models`, `models/text_encoders`, and `models/vae`. These are large model files; they are intentionally not stored in this GitHub repository. If Hugging Face requires it, sign in and accept the model's **Qwen Research License** before downloading. Follow that license's terms for your use.

Restart ComfyUI and verify that the official Qwen-Image-2.1 text-to-image template loads with no missing model or node warnings. Export the workflow as **API format** (ComfyUI's API/prompt export, not the regular canvas workflow JSON) and save it somewhere readable by the Saarthi Node.js server. The workflow must generate and save at least one image. If the graph has multiple prompt text inputs, note the Qwen prompt node's ID.

## 2. Configure Saarthi

Copy `.env.example` to `.env` if you have not already. Set:

```dotenv
AI_PROVIDER=nvidia
NVIDIA_API_KEY=your-private-key
IMAGE_PROVIDER=qwen-comfy
QWEN_COMFY_URL=http://127.0.0.1:8188
QWEN_COMFY_WORKFLOW_FILE=/absolute/path/to/qwen-image-2.1-api.json
# Optional, when the workflow has more than one text prompt field:
QWEN_COMFY_PROMPT_NODE_ID=123
CLOUDFLARE_ENABLED=false
```

Use a Windows path such as `C:\\ComfyUI\\workflows\\qwen-image-2.1-api.json` in `.env`. On Windows or another host, set `QWEN_COMFY_URL` to the address where ComfyUI is reachable. The API bridge replaces string-valued `prompt`, `text`, or `positive_prompt` inputs in the selected node (or in all nodes if no node ID is specified).

If Saarthi runs in a container or on a different computer from ComfyUI, `127.0.0.1` points to the Saarthi container/computer—not the other host. Set `QWEN_COMFY_URL` to a reachable LAN address and ensure firewall rules allow the connection. Keep ComfyUI's API on a trusted local network; do not expose its unauthenticated API directly to the public internet.

Start ComfyUI first, then run Saarthi as usual (`npm install`, `node server.js`). You can inspect `/api/health`; its `imageGeneration` property reports the active provider and whether a workflow path is configured. Image requests are routed to the hidden Saarthi Image Creator automatically. `/upgradify` still opts into prompt enhancement; otherwise Saarthi sends the user's description without rewriting it.

## Cloudflare testing

To test the retained Cloudflare integration later, explicitly set `CLOUDFLARE_ENABLED=true` and configure its account ID/token. When false (the default), Saarthi does not call Cloudflare at startup, use its image endpoint, or use it as a chat fallback.

## Official references

- [ComfyUI Qwen-Image-2.1 tutorial and templates](https://docs.comfy.org/tutorials/image/qwen/qwen-image-2-1)
- [Comfy-Org Qwen-Image-2.1 model card, files, and license](https://huggingface.co/Comfy-Org/Qwen-Image-2.1)
- [Original QwenLM project](https://github.com/QwenLM/Qwen-Image-2.1)
