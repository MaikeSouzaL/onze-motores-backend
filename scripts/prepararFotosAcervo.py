"""
Prepara as fotos do acervo para o banco (passo 1 de 2; o passo 2 é `npm run seed:acervo-fotos`).

Entrada: as duas pastas que vieram da calculadora desktop.
  --fichas   "Acervo de Motores - Fichas Individuais"  (uma foto por ficha, na ordem de data/acervo-motores.json)
  --modelos  "Acervo de Motores - Imagens"             (uma foto por modelo/carcaça; reserva quando a da ficha falta)
Saída (--saida): uma pasta com
  fotos/<id>.jpg        foto grande (até 900 px no lado maior)
  fotos/<id>-mini.jpg   miniatura da lista (até 200 px)
  manifesto.json        qual foto vai em cada ficha (pela ordem do acervo) e o tamanho de cada foto

Toda foto sai em JPEG (qualquer celular abre), sem metadados, com a transparência pintada de branco e girada
conforme o EXIF. O <id> é o começo do SHA-1 do arquivo original: a mesma foto usada em várias fichas é gravada
uma vez só. Fotos tiradas das pastas (por não serem de motor) simplesmente não entram: a ficha fica com a foto
do modelo ou, sem nenhuma, com a foto do tipo de motor que o app já mostra.

Uso:
  python -I scripts/prepararFotosAcervo.py --fichas "<pasta>" --modelos "<pasta>" --saida "<pasta de saída>"
Requer Pillow.
"""
import argparse
import csv
import hashlib
import json
import os
import sys
from datetime import datetime, timezone

from PIL import Image, ImageOps

GRANDE = 900
MINI = 200
EXTENSOES = (".jpg", ".jpeg", ".png", ".webp")


def ler_csv(caminho):
    with open(caminho, encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f))


def id_do_arquivo(caminho):
    with open(caminho, "rb") as f:
        return hashlib.sha1(f.read()).hexdigest()[:16]


def para_rgb(im):
    im = ImageOps.exif_transpose(im)
    if im.mode in ("RGBA", "LA", "P"):
        im = im.convert("RGBA")
        fundo = Image.new("RGBA", im.size, (255, 255, 255, 255))
        fundo.alpha_composite(im)
        return fundo.convert("RGB")
    return im.convert("RGB")


def gravar(im, lado, destino, qualidade):
    copia = im.copy()
    copia.thumbnail((lado, lado), Image.LANCZOS)
    copia.save(destino, "JPEG", quality=qualidade, optimize=True, progressive=True)
    return copia.size, os.path.getsize(destino)


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--fichas", required=True)
    p.add_argument("--modelos", required=True)
    p.add_argument("--saida", required=True)
    p.add_argument("--acervo", default=os.path.join(os.path.dirname(__file__), "..", "data", "acervo-motores.json"))
    a = p.parse_args()

    registros = json.load(open(a.acervo, encoding="utf-8"))["m"]
    fichas = ler_csv(os.path.join(a.fichas, "Fichas Individuais.csv"))
    modelos = ler_csv(os.path.join(a.modelos, "Todos os Registros.csv"))
    if not (len(registros) == len(fichas) == len(modelos)):
        sys.exit(f"Contagens diferentes: acervo {len(registros)}, fichas {len(fichas)}, modelos {len(modelos)}")

    pasta_fotos = os.path.join(a.saida, "fotos")
    os.makedirs(pasta_fotos, exist_ok=True)
    fotos = {}  # id -> metadados
    saida_fichas = []
    contagem = {"ficha": 0, "modelo": 0, "sem": 0}

    for i, (r, fi, mo) in enumerate(zip(registros, fichas, modelos)):
        # confere a ordem: marca e carcaça da linha batem com o registro do acervo
        marca = r.get("m") or "Generico"
        if fi["Marca"] != marca or mo["Marca"] != marca or (r.get("c") or "") != fi["Carcaca"]:
            sys.exit(f"Linha {i + 1} fora de ordem: acervo {marca}/{r.get('c')} x fichas {fi['Marca']}/{fi['Carcaca']}")

        escolha, origem = None, "sem"
        for pasta, nome, rotulo in ((a.fichas, fi["Arquivo da imagem"], "ficha"), (a.modelos, mo["Imagem"], "modelo")):
            caminho = os.path.join(pasta, nome)
            if nome and nome.lower().endswith(EXTENSOES) and os.path.isfile(caminho):
                escolha, origem = caminho, rotulo
                break
        contagem[origem] += 1
        if not escolha:
            saida_fichas.append({"i": i, "m": marca, "c": r.get("c") or "", "foto": None})
            continue

        fid = id_do_arquivo(escolha)
        if fid not in fotos:
            with Image.open(escolha) as im:
                im.load()
                rgb = para_rgb(im)
            (lg, ag), bytes_grande = gravar(rgb, GRANDE, os.path.join(pasta_fotos, f"{fid}.jpg"), 80)
            _, bytes_mini = gravar(rgb, MINI, os.path.join(pasta_fotos, f"{fid}-mini.jpg"), 78)
            fotos[fid] = {"largura": lg, "altura": ag, "bytes": bytes_grande, "bytesMini": bytes_mini, "arquivo": os.path.basename(escolha)}
        saida_fichas.append({"i": i, "m": marca, "c": r.get("c") or "", "foto": fid, "origem": origem})

    # versão: muda quando muda qualquer foto ou a escolha de alguma ficha (o app baixa o pacote de novo)
    resumo = json.dumps([(x["i"], x["foto"]) for x in saida_fichas]).encode()
    versao = hashlib.sha1(resumo).hexdigest()[:10]
    manifesto = {
        "gerado": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "versao": versao,
        "total": len(saida_fichas),
        "contagem": contagem,
        "fotos": fotos,
        "fichas": saida_fichas,
    }
    with open(os.path.join(a.saida, "manifesto.json"), "w", encoding="utf-8") as f:
        json.dump(manifesto, f, ensure_ascii=False)
    total_bytes = sum(x["bytes"] + x["bytesMini"] for x in fotos.values())
    print(f"fichas {len(saida_fichas)} | foto da ficha {contagem['ficha']} | do modelo {contagem['modelo']} | sem foto {contagem['sem']}")
    print(f"fotos distintas {len(fotos)} | {total_bytes / 1048576:.1f} MB | versão {versao}")


if __name__ == "__main__":
    main()
