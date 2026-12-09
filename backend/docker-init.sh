#!/bin/sh
set -e

echo "========================================"
echo "Verificando inicialização do banco..."
echo "========================================"

if [ -f /state/database_initialized ]; then
    echo "Banco já foi inicializado anteriormente."
    echo "Pulando importação."
    exit 0
fi

echo "Primeira execução."
echo "Importando os dados..."

python scripts/main_db.py

touch /state/database_initialized

echo "========================================"
echo "Banco inicializado com sucesso!"
echo "========================================"
