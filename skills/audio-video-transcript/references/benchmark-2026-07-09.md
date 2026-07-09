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
| `large-v3` | not cached | no |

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

Conclusion:

- Current reliable default: `small`.
- `large-v3` is not currently available offline on this machine.
- Do not use `large-v3` by default until it is downloaded and benchmarked at `>= 3.0x` realtime on representative media.
