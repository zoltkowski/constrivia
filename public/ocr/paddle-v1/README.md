# Offline PaddleOCR resources

`latin-rec.onnx` is the official PaddlePaddle latin_PP-OCRv5_mobile_rec ONNX model,
downloaded unchanged from https://huggingface.co/PaddlePaddle/latin_PP-OCRv5_mobile_rec_onnx
at commit `89d3a50` (Apache-2.0).
SHA256: `7888113072263cb471b93f66dd5e2ad70548dc526fa1ace760d0d973dd121498`.
`inference.yml` is the upstream metadata from the same commit;
`latin_dict.txt` extracts its 836 character_dict entries, in the original order.
CTC adds a blank class first and a space last (838 output classes).

The WASM and MJS files are unmodified from onnxruntime-web 1.22.0 (MIT),
using one CPU thread so cross-origin isolation is unnecessary.
All inference runs locally. Resources are precached by the application service worker.
Each asset is below Cloudflare Pages' 25 MiB per-file limit.
