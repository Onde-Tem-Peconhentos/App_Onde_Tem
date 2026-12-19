# Onde Tem Peçonhentos — Como iniciar o ambiente de testes

Este guia permite retomar os testes após desligar o computador, **sem alterar a produção**.

## 1. O que existe no projeto

- **VM Ubuntu:** `ondetem@143.107.183.83`
- **Pasta do repositório na VM:** `~/App_Onde_Tem`
- **Compose de testes:** `docker-compose.test.yml`
- **Frontend de testes (na VM):** `http://127.0.0.1:8081`
- **Backend de testes (na VM):** `http://127.0.0.1:8001`
- **PostgreSQL de testes (na VM):** porta local `5433`, banco `ondetem_teste`
- **Site em produção:** `https://ondetem.icmc.usp.br` — **não utilizar para validar modificações**.

Os testes rodam na VM, e o navegador do seu computador os acessa por um **túnel SSH**. Desligar o computador fecha o túnel, **mas não necessariamente para os containers da VM**.



## 2. Passo a passo normal (depois de ligar o computador)

### Passo 1 — Entrar na VM

Abra um terminal (PowerShell no Windows ou Terminal no Linux/macOS) no **seu computador**:

```bash
ssh ondetem@143.107.183.83
```

Você verá um prompt parecido com `ondetem@ondetem:~$`.

### Passo 2 — Entrar na pasta do projeto

Execute **na VM**:

```bash
cd ~/App_Onde_Tem
```

### Passo 3 — Verificar se os containers de testes já estão rodando

Ainda **na VM**:

```bash
docker ps --format 'table {{.Names}}\t{{.Status}}\t{{.Ports}}'
```

Procure estes três nomes:

| Container | Função |
| --- | --- |
| `ondetem-postgres-test` | Banco de dados de testes |
| `ondetem-backend-test` | API de testes |
| `ondetem-frontend-test` | Interface de testes |

Se os três aparecerem com status `Up`, **não precisa executar nenhuma inicialização**: vá ao Passo 5.

### Passo 4 — Iniciar somente os serviços de testes, se estiverem parados

**Na VM**, dentro de `~/App_Onde_Tem`, execute **um comando por vez**:

```bash
docker compose -f docker-compose.test.yml up -d --no-deps postgres-test
```

```bash
docker compose -f docker-compose.test.yml up -d --no-deps backend-test
```

```bash
docker compose -f docker-compose.test.yml up -d --no-deps frontend-test
```

Confira novamente:

```bash
docker ps --format 'table {{.Names}}\t{{.Status}}\t{{.Ports}}'
```

**Nota:** estes comandos iniciam os serviços nomeados de testes e não deveriam exigir reconstrução de imagens. Se algum falhar, **pare e verifique o erro** antes de tentar outra ação; não execute `down`.

### Passo 5 — Abrir um SEGUNDO terminal no computador

**Não feche** o terminal conectado à VM. Em um **novo terminal no seu computador**, execute:

```bash
ssh -N -L 8081:127.0.0.1:8081 ondetem@143.107.183.83
```

Deixe esse segundo terminal aberto enquanto estiver testando. É normal ele não mostrar nenhuma mensagem após conectar.

### Passo 6 — Abrir a interface de testes

No **navegador do seu computador**, acesse:

**http://localhost:8081**

Isso abre **o frontend de testes**, não a produção.

## 3. Verificações simples de funcionamento

Execute os comandos **na VM**:

**Frontend:**

```bash
curl -I --max-time 15 http://127.0.0.1:8081/
```

**API de municípios pelo frontend de testes:**

```bash
curl -sS -o /dev/null --max-time 15 \
  -w 'Municipios: HTTP %{http_code} | Tempo: %{time_total}s\n' \
  http://127.0.0.1:8081/api/dashboard/municipios
```

Esperado: resposta `HTTP 200`. Em um teste anterior, a API retornou 645 municípios, incluindo São Carlos. Esse número é referência histórica; se mudar, investigar antes de concluir que houve erro.

## 4. Se algo não funcionar

### `http://localhost:8081` não abre

1. Veja se o **segundo terminal** com `ssh -N -L ...` ainda está aberto.
2. Na VM, execute `docker ps` e confira `ondetem-frontend-test`.
3. Na VM, execute `curl -I http://127.0.0.1:8081/`.
4. Se houver falha, envie **a mensagem exata** do terminal para o diagnóstico.

### Um container de testes iniciou, mas continua falhando

**Na VM**, visualize as últimas mensagens sem reiniciar a produção:

```bash
docker logs --tail 50 ondetem-frontend-test
```

```bash
docker logs --tail 50 ondetem-backend-test
```

```bash
docker logs --tail 50 ondetem-postgres-test
```

Não publique logs que contenham senhas, tokens ou dados pessoais; oculte esses trechos.

### O terminal do túnel indica que a porta 8081 já está em uso

Pode existir um túnel SSH anterior ou outro programa ocupando a porta no seu computador. **Não encerre processos aleatoriamente.** Identifique a origem primeiro; podemos escolher outra porta local se necessário.

## 5. Quando precisar testar uma mudança de código

**Somente com autorização para implementar a tarefa atual.** Antes de editar ou reconstruir, confirme a versão na VM:

```bash
cd ~/App_Onde_Tem
git status --short
```

Para mudanças apenas no frontend de testes, o procedimento já utilizado no projeto foi:

```bash
docker compose -f docker-compose.test.yml build frontend-test
```

```bash
docker compose -f docker-compose.test.yml up -d --no-deps frontend-test
```

**Não executar build ou deploy automaticamente ao iniciar os testes.** Alterações no backend ou no banco exigem instruções e aprovação específicas.

## 6. Regras de segurança do projeto

- **Nunca execute** `docker compose down -v`: isso pode excluir volumes e dados.
- **Não execute** `docker compose down` nem `--remove-orphans` usando o compose de testes: testes e produção compartilham o mesmo nome de projeto Compose (`app_onde_tem`) e há risco de afetar containers de produção.
- Não execute `docker system prune`, remoções de volume, migrações destrutivas ou comandos `DROP` sem um procedimento revisado.
- Não copie nem compartilhe o arquivo `.env` com credenciais.
- Não altere os arquivos e containers de produção sem autorização **separada e explícita**.
- Teste uma pendência por vez e documente no Notion antes de avançar.

## 7. Onde registrar os checkpoints

Planejamento: [Onde Tem Peçonhentos — Plano de melhorias e checkpoints](https://app.notion.com/p/436cdad34a9e81e9a3d1d0f98d87aa34)

Checkpoint atual: **HOME-02 — mapa ilustrativo regional da Home**, em diagnóstico. A melhoria da Busca relacionada ao conflito entre GPS e município manual está registrada no **BUSCA-01**.

---

**Resumo rápido para o uso diário:** conectar à VM → `cd ~/App_Onde_Tem` → `docker ps` → iniciar apenas os serviços de testes que estiverem parados → abrir outro terminal para o túnel SSH → acessar `http://localhost:8081`.
