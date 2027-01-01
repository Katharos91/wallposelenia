# ============================================================================
# Wallposelenia Studio (Flor de Noche) · © 2026 Mistic_Labs / Katharos91
# https://github.com/Katharos91/wallposelenia · Licensed under MIT
# ============================================================================
"""SAM con menos memoria: la atención global se calcula por turnos de dos cabezas (mismas cuentas, sin 12 matrices de 4096x4096 a la vez)."""
from contextlib import contextmanager


@contextmanager
def por_turnos():
    import torch
    from segment_anything.modeling import image_encoder as ie
    antes = ie.Attention.forward

    def forward(self, x):
        B, H, W, _ = x.shape
        if H * W < 4096:
            return antes(self, x)
        q, k, v = self.qkv(x).reshape(B, H * W, 3, self.num_heads, -1).permute(2, 0, 3, 1, 4).reshape(3, B * self.num_heads, H * W, -1).unbind(0)
        y = []
        for i in range(0, len(q), 2):
            a = (q[i:i + 2] * self.scale) @ k[i:i + 2].transpose(-2, -1)
            if self.use_rel_pos:
                a = ie.add_decomposed_rel_pos(a, q[i:i + 2], self.rel_pos_h, self.rel_pos_w, (H, W), (H, W))
            a = a.softmax(dim=-1)
            y.append(a @ v[i:i + 2])
            del a
        return self.proj(torch.cat(y).view(B, self.num_heads, H, W, -1).permute(0, 2, 3, 1, 4).reshape(B, H, W, -1))

    ie.Attention.forward = forward
    try:
        yield
    finally:
        ie.Attention.forward = antes


def predictor(modelo):
    """SamPredictor que mira por turnos. WHY vaciar antes y después: al mirar una imagen, SAM deja trabajo apartado en la tarjeta, y
    Windows lo cuenta como memoria comprometida del equipo; se sumaba a lo de DINO."""
    import torch
    from segment_anything import SamPredictor

    class Ligero(SamPredictor):
        def set_image(self, *a, **k):
            torch.cuda.empty_cache()
            with por_turnos():
                super().set_image(*a, **k)
            torch.cuda.empty_cache()

    return Ligero(modelo)


if __name__ == '__main__':   # por turnos sale lo mismo, y al salir queda la función de siempre
    import torch
    from segment_anything.modeling import image_encoder as ie
    torch.manual_seed(0)
    capa = ie.Attention(6, num_heads=3, use_rel_pos=True, input_size=(64, 64)).eval()
    torch.nn.init.normal_(capa.rel_pos_h); torch.nn.init.normal_(capa.rel_pos_w)
    x, antes = torch.randn(1, 64, 64, 6), ie.Attention.forward
    with torch.no_grad():
        uno = capa(x)
        with por_turnos():
            assert ie.Attention.forward is not antes
            otro = capa(x)
    assert torch.allclose(uno, otro, atol=1e-5), float((uno - otro).abs().max())
    assert ie.Attention.forward is antes
    print('ok: turnos')
