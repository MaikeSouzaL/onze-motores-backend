# Deploy do backend Onze Motores (redesign 2.0)

Este documento descreve o que mudou para publicar o backend endurecido e com a API `/api/v2`.
O processo de deploy continua o mesmo: `npm start`, variável `PORT`, Dockerfile, `deploy-ubuntu.sh`,
`ecosystem*.json`, confs do nginx e o export da Vercel seguem funcionando sem alteração.

## 1. Variáveis de ambiente novas

Todas têm padrão seguro. Nenhuma é obrigatória para o servidor subir, mas
`FIREBASE_PROJECT_ID` é necessária para aceitar o login do app novo.

| Variável | Padrão | Para que serve |
|---|---|---|
| `AUTH_MODO` | `transicao` | `transicao` atende também requisições sem token (apenas registra em log); `estrito` exige token (401). |
| `FIREBASE_PROJECT_ID` | vazio (verificação Firebase desligada, aviso no log) | Id do projeto **Firebase** em que o app faz login: `onzemotoresapp-93848` (o `projectId` de `src/services/firebaseConnecton.ts` do app). **Não** use `apponzemotores`: esse é o projeto do Google Cloud das credenciais do Drive, e com ele todo login do app novo dá 401. Se o valor estiver errado, o log mostra `[AUTH] AVISO: chegou ID token do projeto Firebase ...`. |
| `AUTH_ACEITAR_LEGADO` | `1` em transição, `0` em estrito | Aceita o JWT antigo (assinado com `JWT_SECRET`). |
| `AUTH_ADMIN_LEGADO` | `0` | Se `1`, um JWT legado sem prova de identidade pode ser admin. Só ligar se as telas admin do app antigo ainda precisarem. |
| `CORS_ORIGENS` | vazio (comportamento antigo: qualquer origem) | Lista separada por vírgula. Defina em produção. |
| `TRUST_PROXY` | `1` | Número de proxies confiáveis para pegar o IP real (limite de taxa). |
| `JSON_LIMITE_LEGADO` | `25mb` | Limite do corpo JSON das rotas antigas. `/api/v2` usa `1mb`; `/api/v2/arquivos` usa `22mb`. |
| `CONFIG_PERMITE_API` | `0` | Se `1`, `POST /config` pode alterar o bloco `api` (URLs). Por padrão ele é ignorado. |
| `ERROS_DETALHADOS` | `0` | Se `1`, erros 5xx mostram a mensagem. Em produção deixe desligado. |
| `RATE_LIMIT_DESLIGADO` | `0` | `1` desliga o limite de taxa (use só em testes). |
| `RATE_LIMIT_AUTH`, `_PDF`, `_EXPORT`, `_BACKUP`, `_UPLOAD` | 30, 20, 15, 5, 40 por minuto | Ajuste fino do limite por IP. |
| `PDF_MAX_CONCORRENTES` | `2` | PDFs renderizados ao mesmo tempo. |
| `PDF_TIMEOUT_MS` | `45000` | Tempo máximo de uma renderização de PDF. |
| `BACKUP_DESLIGADO` | vazio (backup diário às 3h ligado) | **Não definir em produção.** `1` desliga o backup diário para o Drive numa cópia local do banco. |
| `MONGODUMP_PATH` | `mongodump` do PATH no Linux (no Windows, `C:\mongodb-database-tools\bin\mongodump.exe`) | Caminho do `mongodump` usado pelo backup das 3h. No servidor: `/usr/bin/mongodump`. Antes de 2026-12-04 o padrão era só o caminho do Windows, e o backup falhou todos os dias no servidor Linux. |
| `ARMAZENAMENTO` | `banco` (desde dez/2026; antes era o Drive) | **Não definir em produção.** Onde ficam as fotos e PDFs enviados pelo app e pelo painel. `banco`: no próprio MongoDB (GridFS, coleções `midia.files`/`midia.chunks`), servidos em `GET /api/v2/midia/arquivo?id=<id>` (seção 9). `drive`: volta a mandar para o Google Drive. `local`: disco, só para desenvolvimento e QA no celular. Vale também para as rotas antigas (termos, motores, renomear PDF): fora de `drive` elas nunca enviam, renomeiam ou apagam arquivos no Drive; um id do Drive é ignorado (a cópia de lá fica como reserva). |
| `ARMAZENAMENTO_PASTA` | `./uploads-local` | Pasta do modo `local` (fica fora do git). |
| `ARMAZENAMENTO_URL_BASE` | `https://api.onzemotores.com.br` | Endereço da API que o celular enxerga, usado nas URLs das fotos e PDFs (no modo `local`, ex.: `http://192.168.1.8:4882`). Não definir em produção. |
| `FIREBASE_WEB_API_KEY` | vazio (o painel admin mostra "login não configurado") | Chave web do projeto Firebase do app, para a entrada com a conta Google no painel `/painel-admin` (seção 8). Não é segredo de servidor (vai para o navegador), mas fica no `.env`, fora do repositório público. |
| `FIREBASE_WEB_APP_ID` | vazio | Opcional. Id do app web do Firebase, se houver um registrado. |
| `PAINEL_DONO_EMAIL` | vazio: fora de produção vale o `role: "admin"` do banco; **em produção ninguém é admin** | E-mail do dono do painel admin (vírgula separa mais de um). Só ele entra sempre e só ele libera outros e-mails no painel (Acessos). Com ele definido, admin é o dono mais os e-mails liberados, e não mais o `role` do banco (seção 8). |
| `PAINEL_PEDIDOS_DE_ACESSO` | vazio: outra conta só vê "Este painel é só para a administração da Onze Motores" e nada é gravado | `1` religa o pedido de acesso: quem entra sem ser admin vira pedido na tela **Acessos** para o dono aceitar ou recusar. Desligado desde 08/12/2026, a pedido do dono (seção 8). |
| `FIREBASE_AUTH_DOMAIN` | `<FIREBASE_PROJECT_ID>.firebaseapp.com` | Opcional. Domínio da janela de login da Google no painel. |
| `ADMOB_OAUTH_CLIENT_ID`, `ADMOB_OAUTH_CLIENT_SECRET` | vazio (a Receita do painel mostra só os anúncios premiados contados pelo servidor) | Cliente OAuth "Aplicativo da Web" do Google Cloud com a AdMob API ativada, para o painel ler quanto os anúncios rendem (seção 8). |
| `ADMOB_OAUTH_RETORNO` | `https://api.onzemotores.com.br/api/admob/oauth` | Opcional. Endereço de retorno da autorização do AdMob; tem de ser igual ao cadastrado no cliente OAuth. |

Variáveis existentes que continuam iguais: `PORT`, `NODE_ENV`, `MONGODB_URI`, `JWT_SECRET`,
`STRIPE_*`, `ALLOWED_ORIGINS` e as do Google Drive (`GOOGLE_DRIVE_*`, `DRIVE_*`).
O armazenamento de arquivos do `/api/v2/arquivos` fica no banco (seção 9) e não precisa do Drive; as credenciais do Drive
continuam no `.env` para o backup das 3h e para a cópia dos arquivos antigos (`npm run arquivos:copiar-do-drive`).

Dependência nova: `puppeteer` (já usado no servidor; agora declarado no `package.json`). Rode `npm ci`.

## 2. Plano de virada (sem derrubar o app antigo)

1. Publicar o backend com `AUTH_MODO=transicao` e `FIREBASE_PROJECT_ID=onzemotoresapp-93848`.
   O app antigo continua funcionando; requisições sem token aparecem no log como `[AUTH:transicao] sem token válido`.
   Confira no log, depois do primeiro login pelo app novo, que **não** aparece `[AUTH] AVISO: chegou ID token do projeto Firebase`.
2. Rodar o seed do acervo (seção 3).
3. Publicar o app novo (envia o ID token do Firebase em `Authorization: Bearer`).
4. Forçar a atualização pelo `VersionApp` (`forcarAtualizacao` / `versaoMinima`, lidos em `GET /api/v2/app`).
5. Quando o log não mostrar mais requisições sem token: `AUTH_MODO=estrito` e reiniciar.

Em transição, com token presente o `uid` do corpo, da query ou da rota é comparado com o do token
(403 se diferente; admin é isento). Em estrito o `uid` é injetado a partir do token (menos para admin, que fica como na transição: sem `uid`, as listas antigas trazem os dados de todos).

## 3. Seed do acervo

O acervo (8216 motores) vem de `data/acervo-motores.json` e é gravado na coleção nova `acervomotors`.
É idempotente (upsert por chave estável) e só toca essa coleção:

```
npm run seed:acervo              # cria/atualiza
npm run seed:acervo -- --limpar  # também remove o que saiu do arquivo
```

Usa `MONGODB_URI` do ambiente. Rode no servidor depois do deploy e sempre que o arquivo mudar.
Para o app novo, `GET /api/v2/acervo/pacote/versao` indica se o pacote mudou.

## 3.1 Fotos do acervo

Rodar o seed do acervo de novo não apaga as fotos (ele só regrava os campos da ficha). As fotos são gravadas em dois
passos, e só tocam `acervofotos` e os campos `foto` e `fotoVersao` de `acervomotors`:

```
# 1) no computador com as pastas de imagens (Python 3 + Pillow): converte tudo para JPEG e monta o manifesto
python scripts/prepararFotosAcervo.py --fichas "<pasta com uma foto por ficha>" --modelos "<pasta com uma foto por modelo>" --saida <pasta>
# 2) no servidor, com a <pasta> copiada para lá
npm run seed:acervo-fotos -- --pasta <pasta>            # idempotente
npm run seed:acervo-fotos -- --pasta <pasta> --limpar   # também apaga fotos que nenhuma ficha usa mais
```

A ficha i do manifesto é o registro i de `data/acervo-motores.json`; o seed confere a ordem (marca e carcaça) antes de
gravar. O lote de 05/12/2026 tem 1.272 fotos (cerca de 37 MB) e a versão `c2d3ccac3a`.

## 4. nginx

Os uploads do app novo chegam em base64 pelo JSON (até 15 MB de PDF = cerca de 20 MB). Use
`client_max_body_size 30m;` (já presente em `nginx-onze-motores.conf`). Em `nginx-secure.conf` o valor é
`10M`: suba para `30M` se o app novo enviar PDFs.

Cadastro por foto (IA): a leitura espera até 105 s (troca de modelo e de IA quando uma está ocupada), e o nginx corta em
60 s por padrão. Nos sites do `api.` e do `www.` (servidor 443), antes do `location /`, vai um bloco só para essa rota
(posto na produção em 07/12/2026):

```nginx
location = /api/v2/motores/ler-anotacao {
    proxy_pass http://localhost:4882;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_read_timeout 120s;
    proxy_send_timeout 120s;
}
```

## 4.1 Backup diário (corrigido em 2026-12-04)

- Gera um arquivo único `backups/backup-AAAA-MM-DDTHH-MM-SS.archive.gz` (`mongodump --archive --gzip`), sem shell e sem
  a URI no log. Antes, cada falha gravava o endereço do banco **com a senha** no `logs/error.log`.
- A cópia fica no servidor por 7 dias (pasta `0700`, arquivo `0600`) e também vai para a pasta do Drive
  (`DRIVE_BACKUP_FOLDER_ID`), que guarda os 7 mais recentes.
- Restaurar: `mongorestore --uri="$MONGODB_URI" --gzip --archive=backups/<arquivo> --nsInclude='onze-motores.*'`
  (acrescente `--drop` só se quiser substituir as coleções atuais).
- Envio ao Drive em partes, do disco para a rede (corrigido em 2026-12-06). Antes o arquivo era lido inteiro na memória:
  com as fotos e PDFs no banco o backup passou de 600 MB, a API estourou o limite de 500 MB do PM2 às 3h, reiniciou e o
  backup do dia não chegou ao Drive. Agora o envio usa uns 100 MB de memória para um arquivo de 700 MB.

## 5. Ações do dono (fora do código)

- **D-007**: as credenciais do Google Drive estão embutidas no bundle do app antigo. Gere novas credenciais
  e atualize o `.env` do servidor depois que o app antigo for desligado. Enquanto o app novo envia arquivos
  pelo backend (`/api/v2/arquivos`), o app não precisa mais delas.
- **D-017**: links das fotos continuam públicos (como no Drive: só quem tem o endereço acha, o id é aleatório de 128 bits).
  Links assinados ficam como evolução futura.
- Telas administrativas do app antigo usam JWT legado sem prova. Com `AUTH_ADMIN_LEGADO=0` elas recebem 403;
  atualize o app ou ligue `AUTH_ADMIN_LEGADO=1` temporariamente.
- Defina `CORS_ORIGENS` e confirme `JWT_SECRET` forte.
- Painel admin na web: domínio autorizado no Firebase, `FIREBASE_WEB_API_KEY` e, para o ganho com anúncios, o cliente
  OAuth do AdMob (seção 8).

## 6. Compatibilidade

- Docker, PM2 (`ecosystem*.json`), `deploy-ubuntu.sh` e o export da Vercel: sem mudanças. O `src/server.js` continua
  exportando `getApp`; a montagem do app está em `src/app.js`.
- Banco: só mudanças aditivas (campos opcionais, entre eles `aceiteTermos` no usuário e os blocos `offer` e `freeFeatures` na configuração, e quatro coleções novas:
  `acervomotors`, `favoritoacervos`, `arquivos` e `usosdiarios`, esta com TTL de 45 dias criado pelo próprio Mongoose; o painel admin
  acrescenta `integracoes`, só com a conexão do AdMob). Sem migração. `esquemaLigacao` não é lido nem alterado pela API nova.
- Respostas das rotas antigas em `/api` mantêm o formato; muda apenas o acesso (401/403) e as validações (400).

## 7. Testes

```
npm test
```

Usa o banco local `onze-motores-test` (apagado no fim), sem Stripe, Drive, push nem e-mail.

## 8. Painel admin na web (`/painel-admin`)

Página estática servida pela própria API em `https://api.onzemotores.com.br/painel-admin` (rota
`src/routes/painelAdmin.js`). O painel é feito em React na pasta `painel-web/` e o resultado do build fica em
`painel-web/pronto/`, dentro do repositório: o servidor não monta nada, só `git pull` + `pm2 restart`. Não precisa de
mudança no nginx (o `api.onzemotores.com.br` já leva tudo para a porta da API) nem de `CORS_ORIGENS` (o painel chama a
API no mesmo endereço).

- **Mudou o painel (fontes em `painel-web/src`)?** No computador: `cd painel-web && npm ci && npm test && npm run build`
  e commitar `painel-web/pronto/` junto com as fontes.
- **Painel antigo:** o primeiro painel (JS puro, pasta `painel-admin/`) saiu em 2026-12-06, quando o dono aprovou o novo.
  O endereço de teste do novo, `/painel-admin-novo`, só redireciona (301) para `/painel-admin`.

- **Quem entra:** o dono (`PAINEL_DONO_EMAIL`) e os e-mails que ele liberou na tela **Acessos** (coleção `acessospainel`).
  A entrada é com a conta Google (Firebase), a mesma do app, e o e-mail só vale confirmado (`email_verified`). Quem entra
  com outra conta só vê que o painel é da administração (nada é gravado); a equipe entra pelo e-mail que o dono libera em
  Acessos. Com `PAINEL_PEDIDOS_DE_ACESSO=1`, quem entra com outra conta vira um **pedido** na tela Acessos, que só o dono
  vê, para aceitar ou recusar. As telas de fora do painel (entrar, sem acesso) levam a barra do site com os links do
  cabeçalho dele e "Voltar ao site"; lá dentro, o menu também tem "Voltar ao site". Com o dono definido, o
  papel de admin de cada chamada vem dessa lista e não do `role` do banco: um admin antigo fora da lista perde as rotas de
  admin (no painel e no app) até o dono liberar o e-mail dele. Cada chamada é conferida no servidor (`exigirAdmin`).
  `GET /api/painel/eu` fica fora do `/api/v2` de propósito: não cria conta para quem entra com uma conta Google qualquer.
- **Cabeçalhos:** a rota tem CSP própria (libera só o SDK do Firebase em `www.gstatic.com` e a janela de login da Google),
  `noindex` e nenhum cache dos arquivos (`no-cache`), então uma versão nova aparece ao recarregar.
- **Token de teste:** em `NODE_ENV` diferente de `production` e com o JWT antigo aceito, a tela de entrada oferece colar um
  token para testes locais. Em produção (`NODE_ENV=production`) essa opção não existe.

Para ligar em produção (ações do dono):

1. **Dono do painel.** `PAINEL_DONO_EMAIL=<e-mail Google do dono>` no `.env` do servidor (antes de publicar esta versão:
   em produção, sem ele, ninguém é admin).
2. **Login no painel.** No console do Firebase do app (projeto de `FIREBASE_PROJECT_ID`):
   - Authentication > Configurações > Domínios autorizados: adicionar `api.onzemotores.com.br` e `www.onzemotores.com.br`
     (o painel também abre em `https://www.onzemotores.com.br/painel-admin/`; sem o domínio aqui, o login com Google falha).
   - Configurações do projeto > Geral: copiar a "Chave de API da Web" para `FIREBASE_WEB_API_KEY` no `.env` do servidor
     (se houver um app da Web registrado, o id dele pode ir em `FIREBASE_WEB_APP_ID`).
   - O provedor Google já está ligado (é o login do app).
3. **Ganho com anúncios (opcional).** No Google Cloud (pode ser o mesmo projeto do app):
   - Ativar a **AdMob API**.
   - APIs e serviços > Credenciais: criar um "ID do cliente OAuth" do tipo **Aplicativo da Web**, com o URI de
     redirecionamento autorizado `https://api.onzemotores.com.br/api/admob/oauth`. Se a tela de consentimento estiver
     em "Teste", incluir a conta Google dona do AdMob como usuário de teste.
   - Pôr o id e a chave em `ADMOB_OAUTH_CLIENT_ID` e `ADMOB_OAUTH_CLIENT_SECRET` com `bash scripts/ligar-admob.sh` (como root, no
     servidor): ele pede os dois sem mostrar na tela, guarda uma cópia do `.env`, troca só essas duas linhas e reinicia a API.
     O dono usa o arquivo `ligar-admob-onze-motores.ps1` da Área de Trabalho, que manda os dois para esse script.
   - Reiniciar a API, abrir o painel > Receita > **Conectar o AdMob** e autorizar com a conta dona do AdMob (escopo só de
     leitura de relatórios). O refresh token fica cifrado na coleção nova `integracoes`, com chave derivada do
     `JWT_SECRET`: se o `JWT_SECRET` mudar, basta conectar de novo. "Desconectar" apaga o token.
   - Sem esse passo, a Receita mostra as assinaturas e os anúncios premiados contados pelo próprio servidor.
4. Reiniciar a API (`pm2 restart onze-motores-api --update-env`) e abrir `https://api.onzemotores.com.br/painel-admin`.

A área admin do app continua no app até o dono aprovar tirá-la de lá; o painel usa as mesmas rotas que ela, então os dois
podem ficar no ar juntos.

## 9. Fotos e PDFs no próprio backend, fora do Google Drive (dez/2026)

Desde esta versão, tudo o que o app e o painel enviam (fotos de motor e de cliente, logo, assinatura, PDFs, miniatura dos
termos) fica no MongoDB, como as fotos do acervo: GridFS, coleções `midia.files` e `midia.chunks`. O endereço é
`https://api.onzemotores.com.br/api/v2/midia/arquivo?id=<id>` (público como o link do Drive; id aleatório de 128 bits;
cache de 1 ano). O "?id=" é o mesmo formato das URLs antigas do Drive, então o app que está na loja não muda: ele já
envia pelo `POST /api/v2/arquivos` e apaga pelo `DELETE /api/v2/arquivos/:id` com o id tirado da URL.

Publicar (só código, sem `npm ci`):
1. Backup do banco: `mongodump --uri="$URI" --archive=/root/backups-mongo/antes-arquivos-no-banco-<data>.archive.gz --gzip`.
2. `git pull --ff-only origin main` e `pm2 restart onze-motores-api --update-env`. Daqui para frente, arquivo novo vai
   para o banco. Os antigos continuam no Drive até o passo 3.
3. Copiar os antigos (rode no servidor, em `/var/www/backend`):
   - `npm run arquivos:copiar-do-drive` só simula: conta os arquivos citados (motores, PDFs salvos, miniaturas de termos,
     fotos de clientes, logos), confere cada um no Drive e soma o tamanho. Não grava nada.
   - `npm run arquivos:copiar-do-drive -- --aplicar` copia e troca os endereços nos documentos (sem mudar o `updatedAt`).
     Pode ser interrompido e rodado de novo: o que já foi copiado não é baixado outra vez. `--limite 10` faz só 10.
   - Falhas (arquivo apagado ou sem acesso no Drive) ficam listadas e o documento continua com o endereço do Drive.
   - `npm run arquivos:copiar-do-drive -- --desfazer` volta os endereços do Drive (as cópias ficam no banco).
4. As cópias no Drive **não são apagadas**: ficam como reserva até o dono mandar apagar. O celular pode ter os endereços
   antigos em cache por um tempo; espere algumas semanas antes de apagar a pasta do Drive.

O backup das 3h continua indo para a pasta do Drive (é a cópia fora do servidor) e agora leva também as fotos e PDFs, então
fica maior. A anotação de cada cópia fica na coleção `copiasdodrive` (id do Drive, id no banco e cada endereço trocado).
