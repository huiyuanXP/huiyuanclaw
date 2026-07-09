# RemoteLab STT Benchmark Snapshot - 2026-07-09

Machine:

- CPU: AMD Ryzen Z1 Extreme, 8 cores / 16 threads
- CUDA: unavailable to CTranslate2 (`get_cuda_device_count() == 0`)
- faster-whisper: 1.2.1 via `/home/ally/.hermes/hermes-agent/venv`
- CTranslate2: 4.7.1
- AV: 17.0.1
- Supported CPU compute types: `int8`, `int8_float32`, `float32`

Cached local faster-whisper models:

| Model | Cache size | Offline load |
|-------|------------|--------------|
| `tiny` | 75 MB | yes |
| `small` | 464 MB | yes |
| `base` | not cached | no |
| `medium` | not cached | no |
| `large-v3` | 2.9 GB | yes |

Benchmark source:

- File: `shared/日常琐事与生活反思.m4a`
- Duration: 331.70s
- Language: `zh`
- Device: `cpu`
- Compute type: `int8`

Measured results:

| Model | Scope | Transcribe time | Speed | Notes |
|-------|-------|-----------------|-------|-------|
| `tiny` | first 60s | 1.59s | 37.85x | Fast but poor Chinese accuracy on this sample |
| `small` | first 60s | 6.26s | 9.59x | Good Chinese accuracy |
| `small` | full 331.70s | 31.62s | 10.49x | Good default on this machine |
| `large-v3` | first 60s, beam 5 | 25.08s | 2.39x | Default quality setting, below 3x gate |
| `large-v3` | first 60s, beam 3 | 21.23s | 2.83x | Below 3x gate |
| `large-v3` | first 60s, beam 1 + no VAD | 22.28s | 2.69x | Below 3x gate |
| `large-v3` | first 60s, beam 1 + VAD | 18.00s | 3.33x | Sample-only pass |
| `large-v3` | full 331.70s, beam 1 + VAD | 187.76s | 1.77x | Representative full-file test, below 3x gate |

Conclusion:

- Current reliable default: `small`.
- `large-v3` is available offline on this machine, but it is not fast enough for the requested default policy.
- Do not use `large-v3` by default until it benchmarks at `>= 3.0x` realtime on representative full-length media.

Large-v3 download notes:

- Hugging Face direct access without proxy timed out from this machine.
- PAC domains added for Hugging Face/Xet routing: `cdn-lfs.huggingface.co`, `cdn-lfs-us-1.hf.co`, `us.aws.cdn.hf.co`, `cas-bridge.xethub.hf.co`, `cas-server.xethub.hf.co`, `transfer.xethub.hf.co`, `xethub.hf.co`.
- The active PAC proxy could fetch Hugging Face, but large file throughput was only about 60-190 KB/s.
- `hf-mirror.com` direct Range download worked much faster. The 3,087,284,237-byte `model.bin` was downloaded in 8 parallel ranges, assembled into the standard Hugging Face cache, and verified against SHA256 `69f74147e3334731bc3a76048724833325d2ec74642fb52620eda87352e3d4f1`.
