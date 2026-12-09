from pathlib import Path

import pandas as pd
import numpy as np

from db.models import Posto, engine

BASE_DIR = Path(__file__).resolve().parents[1]
DATA_DIR = BASE_DIR / "data" / "dados_brutos"


def limpar_valor_float(valor):
    """Tenta converter para float, retorna None se falhar"""
    try:
        return float(valor)
    except (ValueError, TypeError):
        return None


def importar_postos():
    print("Lendo arquivo CSV")
    # Lê o CSV. O pandas detecta automaticamente o cabeçalho e tipos.
    df = pd.read_csv(DATA_DIR / "postos_atualizados_2026.csv", dtype={"CNES": str})

    print(f"Total de linhas no CSV: {len(df)}")

    # Vamos criar um DataFrame novo apenas com as colunas que existem no Banco
    df_db = pd.DataFrame()

    # --- Mapeamento: Esquerda (Banco) = Direita (CSV) ---

    df_db['municipio_nome'] = df['MUNICIPIO']

    # A chave estrangeira principal
    # Convertemos para numérico e forçamos erro se não for número, depois removemos NaNs
    df_db['cod_mun7'] = pd.to_numeric(df['ID_IBGE'], errors='coerce')

    df_db['cod_mun6'] = df['ID_MUNICIP']
    df_db['gve'] = df['GVE']
    df_db['ubs'] = df['UNIDADE_DE_SAUDE']
    df_db['endereco'] = df['ENDERECO']

    # Campos booleanos/inteiros (0 ou 1)
    df_db['tem_soro'] = pd.to_numeric(df['TEM_SORO'], errors='coerce').fillna(0).astype(int)
    df_db['tipo_soro'] = df['TIPO_SORO']
    df_db['aberto_24h'] = None
    df_db['telefone'] = df['TELEFONE']
    df_db['cnes'] = df['CNES'].astype('string').str.strip()

    # Coordenadas principais, sem fallback de testes.
    df_db['latitude'] = pd.to_numeric(df['LATITUDE'], errors='coerce')
    df_db['longitude'] = pd.to_numeric(df['LONGITUDE'], errors='coerce')

    # Soros específicos (Flags 0 ou 1)
    cols_soros = {
        'botropico': 'BOTR\u00d3PICO',
        'crotalico': 'CROT\u00c1LICO',
        'elapidico': 'ELAP\u00cdDICO',
        'escorpionico': 'ESCORPI\u00d4NICO',
        'lonomico': 'LON\u00d4MICO',
        'loxoscelico': 'LOXOSC\u00c9LICO',
        'foneutrico': 'FON\u00caUTRICO',
        'laquetico': 'LAQU\u00c9TICO'
    }

    for col_db, col_csv in cols_soros.items():
        # Converte para numérico, se der erro vira 0
        df_db[col_db] = pd.to_numeric(df[col_csv], errors='coerce').fillna(0).astype(int)

    # --- Limpeza Final ---
    # Removemos linhas que por acaso não tenham código IBGE (essenciais para a FK)
    linhas_antes = len(df_db)
    df_db = df_db.dropna(subset=['cod_mun7'])
    df_db['cod_mun7'] = df_db['cod_mun7'].astype(int)

    if len(df_db) < linhas_antes:
        print(f"Aviso: {linhas_antes - len(df_db)} linhas removidas por falta de Código IBGE.")

    # ETAPA 2: simulacao local, sem alteracoes no banco.
    print("SIMULACAO - nenhum registro sera gravado.")
    print("Postos preparados:", len(df_db))
    print("Coordenadas completas:", int(
        df_db[['latitude', 'longitude']].notna().all(axis=1).sum()
    ))
    print("CNES distintos:", df_db['cnes'].nunique(dropna=True))
    return df_db


if __name__ == "__main__":
    importar_postos()
