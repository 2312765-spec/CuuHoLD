"""Bộ trích đặc trưng: ảnh -> vector đã chuẩn hoá L2, dùng thân CLIP đóng băng.

Vì sao CLIP + đầu tuyến tính (hướng của Ojha và cộng sự, "UnivFD", CVPR 2023): không tinh chỉnh cả
mạng, nên cần ít dữ liệu, huấn luyện được trên CPU, và tổng quát hoá sang bộ sinh ảnh chưa từng thấy
tốt hơn nhiều so với mạng tự huấn luyện trên vài loại ảnh AI.

torch/open_clip được nạp muộn trong __init__ để test các phần khác không cần cài chúng.
"""

from __future__ import annotations

import numpy as np
from PIL import Image

CROP_MODES = ("resize", "native")
# final      : vector đầu ra của CLIP (sau tầng chiếu) — mang nhiều ngữ nghĩa ("trong ảnh có gì").
# multilayer : CLS token của TỪNG khối transformer — các tầng giữa giữ nhiều thông tin mức thấp (kết cấu,
#              dấu vết sinh ảnh) hơn tầng cuối, nên ít phụ thuộc vào nội dung ảnh (hướng RINE, ECCV 2024).
FEATURE_SETS = ("final", "multilayer")


def combine_layer_features(layers: list[np.ndarray]) -> np.ndarray:
    """Chuẩn hoá L2 riêng từng tầng rồi nối lại và chia căn bậc hai số tầng → vector đơn vị.

    Chuẩn hoá riêng để tầng có độ lớn lớn không lấn át các tầng khác."""
    parts = [layer / np.maximum(np.linalg.norm(layer, axis=1, keepdims=True), 1e-12) for layer in layers]
    return (np.concatenate(parts, axis=1) / np.sqrt(len(parts))).astype(np.float32)


def native_center_crop(image: Image.Image, size: int = 224) -> Image.Image:
    """Vùng size×size ở giữa, lấy theo điểm ảnh GỐC (không thu nhỏ).

    Thu nhỏ mọi ảnh về 224 làm ảnh AI độ phân giải thấp (128/256 px) bị phóng to và nhoè; "độ phân giải"
    đó là lối tắt chứ không phải dấu vết của ảnh AI. Chỉ phóng to khi cạnh ngắn nhỏ hơn size."""
    img = image.convert("RGB")
    w, h = img.size
    if min(w, h) < size:
        scale = size / min(w, h)
        img = img.resize((max(size, round(w * scale)), max(size, round(h * scale))), Image.Resampling.BICUBIC)
        w, h = img.size
    left, top = (w - size) // 2, (h - size) // 2
    return img.crop((left, top, left + size, top + size))


def check_backbone(model_name: str, pretrained: str) -> None:
    """Trọng số "openai" cần QuickGELU. Ghép với cấu hình GELU thường, open_clip chỉ cảnh báo rồi trả đặc trưng lệch."""
    if pretrained == "openai" and not model_name.endswith("-quickgelu"):
        raise ValueError(f"trọng số openai phải dùng cấu hình {model_name}-quickgelu, không phải {model_name}")


class ClipEmbedder:
    def __init__(
        self,
        model_name: str = "ViT-B-32-quickgelu",
        pretrained: str = "openai",
        device: str = "cpu",
        batch_size: int = 16,
        crop_mode: str = "resize",
        feature_set: str = "final",
    ) -> None:
        if crop_mode not in CROP_MODES:
            raise ValueError(f"crop_mode phải là một trong {CROP_MODES}")
        if feature_set not in FEATURE_SETS:
            raise ValueError(f"feature_set phải là một trong {FEATURE_SETS}")
        check_backbone(model_name, pretrained)
        import open_clip
        import torch

        self._torch = torch
        self._device = device
        self._batch_size = batch_size
        self._crop_mode = crop_mode
        self._feature_set = feature_set
        self._captured: list = []
        # `pretrained` là tên thẻ (ví dụ "openai") hoặc đường dẫn tới file trọng số cục bộ.
        model, _, preprocess = open_clip.create_model_and_transforms(
            model_name, pretrained=pretrained, device=device
        )
        model.eval()
        self._model = model
        self._preprocess = preprocess
        self.dim = int(model.visual.output_dim)
        if feature_set == "multilayer":
            blocks = model.visual.transformer.resblocks
            for block in blocks:
                # đầu ra mỗi khối: (batch, token, width); token 0 là CLS
                block.register_forward_hook(lambda _m, _i, out: self._captured.append(out[:, 0].float()))
            self.dim = len(blocks) * int(model.visual.transformer.width)

    def embed(self, images: list[Image.Image]) -> np.ndarray:
        torch = self._torch
        out: list[np.ndarray] = []
        with torch.inference_mode():
            for start in range(0, len(images), self._batch_size):
                chunk = images[start : start + self._batch_size]
                if self._crop_mode == "native":
                    # đã 224x224 nên bước Resize của CLIP thành phép giữ nguyên
                    chunk = [native_center_crop(im) for im in chunk]
                batch = torch.stack([self._preprocess(im.convert("RGB")) for im in chunk]).to(self._device)
                self._captured.clear()
                feats = self._model.encode_image(batch)
                if self._feature_set == "multilayer":
                    out.append(combine_layer_features([c.cpu().numpy() for c in self._captured]))
                else:
                    feats = feats / feats.norm(dim=-1, keepdim=True)
                    out.append(feats.cpu().numpy().astype(np.float32))
        return np.vstack(out) if out else np.zeros((0, self.dim), dtype=np.float32)
