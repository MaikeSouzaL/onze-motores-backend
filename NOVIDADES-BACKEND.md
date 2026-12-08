# Novidades do backend (redesign 2.0)

Resumo do que mudou e o contrato exato da nova API `/api/v2`. Para publicar, veja `DEPLOY.md`.

## 1. Autenticação

- `Authorization: Bearer <token>` aceita o **ID token do Firebase** (verificado sem service account, com os
  certificados públicos do Google; confere aud, iss, exp, iat, sub) ou o **JWT legado**.
- `req.user = {uid, email, role, via: 'firebase'|'legado', prova}`. O papel (`role`) sempre vem do banco.
- `AUTH_MODO=transicao`: sem token a rota antiga ainda responde (e vai para o log); com token, o `uid` de
  corpo/query/rota precisa ser o do token (403 se não; admin é isento).
- `AUTH_MODO=estrito`: sem token 401, e o `uid` é injetado a partir do token. Admin fica como na transição (sem `uid`, as listas antigas, como os pedidos de ficha, trazem os de todos).
- Rotas de admin exigem admin nos dois modos. JWT legado sem prova de identidade não é admin (salvo `AUTH_ADMIN_LEGADO=1`).
- Erros de autenticação: 401 `{success:false, codigo:'NAO_AUTENTICADO'|'TOKEN_INVALIDO'}`.
- **Atenção ao publicar:** `FIREBASE_PROJECT_ID` tem de ser o projeto Firebase em que o app faz login, não o projeto
  do Google Cloud das credenciais do Drive. Com o valor errado, todo login do app novo dá 401. Valor e sintoma no log
  em `DEPLOY.md`.

### POST /api/auth/google (contrato alterado)
Corpo: `{idToken, ...}`. Com `idToken` válido, o uid/e-mail vêm do token e o corpo é ignorado.
Resposta inclui `novo` (conta criada agora) e `verificado: true`. Sem `idToken` só funciona em transição
(app antigo, `verificado: false`). Erros: 400 dados inválidos, 401 token recusado, 409 `CONTA_DIVERGENTE`
(e-mail já existe com outro uid: impede sequestro por e-mail).

## 2. API /api/v2

Todas exigem login, exceto `GET /app` e `GET /midia/...`. Erros no formato `{success:false, codigo, message}`.

### GET /api/v2/midia/tipos-motor (público)
Fotos ilustrativas por tipo de motor: a reserva da ficha do acervo sem foto própria (ver a rota abaixo). O app não embute foto de conteúdo: lê daqui.
Resposta `{ success, data: { versao, fotos: [{ tipo, url, autor, licenca, pagina }] } }`. Cada imagem em
`GET /api/v2/midia/tipos-motor/<tipo>.jpg` (cache de 7 dias). Os arquivos ficam em `midia/tipos-motor/` no repositório;
para trocar uma foto, substitua o arquivo, ajuste os créditos em `src/controllers/v2/midia.js` e suba `VERSAO_FOTOS_TIPO`.

### GET /api/v2/midia/acervo/<id>.jpg e <id>-mini.jpg (público, desde 05/12/2026)
Foto de cada motor do acervo. A ficha traz `foto` (id de 16 letras hex, os 16 primeiros do SHA-1 do arquivo original);
8.204 das 8.216 fichas têm foto. Grande até 900 px e miniatura até 200 px, sempre JPEG (o lote original tinha JPG, PNG,
WebP e GIF; tudo é convertido, com transparência sobre fundo branco e sem metadados), então abre em qualquer celular.
Cache de 1 ano `immutable` (o id muda se a foto mudar), `ETag` com 304. Id fora do formato ou desconhecido: 404.
As fotos ficam no banco, coleção `acervofotos` (uma vez cada; várias fichas do mesmo modelo usam a mesma). Como gravar:
`DEPLOY.md`, seção 3.1.

### GET /api/v2/app (público)
```json
{ "manutencao": false, "versaoMinima": "2.0.0", "forcarAtualizacao": false, "bloquearMotoresGratis": false,
  "mensagemManutencao": null }
```
`mensagemManutencao`: texto que o admin escreve (Admin › Sistema) para a tela de manutenção, ou `null` (o app usa o
texto padrão). Fica em `AppConfig.general.maintenanceMessage` (campo novo, opcional, até 300 caracteres, padrão
vazio), salvo pelo mesmo `POST /api/config` de antes. Configuração antiga sem o campo continua valendo.

### GET /api/v2/me
```json
{
  "usuario": { "uid": "...", "email": "...", "nome": "...", "foto": "...", "papel": "admin|dono|funcionario" },
  "plano": { "tipo": "gratis|teste|mensal|anual",
             "situacao": "gratis|teste|ativo|pagamento-pendente|vencido|cancelado",
             "pago": false, "diasRestantesTeste": 0, "venceEm": null },
  "permissoes": { "verMotores": true, "cadastrarMotores": true, "editarMotores": true, "excluirMotores": true,
                  "gerarPdf": true, "orcamento": true, "laudo": true, "recibo": true, "garantia": true,
                  "esquemas": true, "soMeusMotores": false, "admin": false },
  "limites": { "motores": { "maximo": null, "usados": 0, "podeAdicionar": true } },
  "app": { "manutencao": false, "versaoMinima": "...", "forcarAtualizacao": false, "bloquearMotoresGratis": false }
}
```
`maximo: null` significa ilimitado. O estado do plano é calculado no servidor (vencidos deixam de valer).
No primeiro acesso com ID token o usuário é criado; e-mail já existente com outro uid retorna 409 `CONTA_DIVERGENTE`.

### POST /api/v2/me/aceite-termos
Corpo `{ "versao": "AAAA-MM-DD" }` (a versão dos Termos e da Política que o app mostrou). Grava no usuário
`aceiteTermos: { versao, em }` e devolve `{ success: true, aceiteTermos }`. Repetir a mesma versão devolve o registro
que já existe, sem mudar a data. Versão fora do formato: 400 `VERSAO_INVALIDA`. Sem token: 401. O app chama depois de
entrar, uma vez por conta e versão, quando a pessoa marcou a caixinha de aceite na tela de entrada.

### Motores
- `GET /api/v2/motores?q=&marca=&fase=1|3&polos=&ranhuras=&favoritos=1&mostrar=todos|meus|acervo&ordem=recentes|marca|potencia&pagina=1&limite=30` (limite máx. 100)
  -> `{ meus:{total,itens}, acervo:{total,itens}, pagina, limite }`.
  Cada item: `id, origem, faseTexto, fase (1|3), polos, ranhuras, potenciaCv, potenciaKw, potenciaKva,
  tipo (motor|gerador), fotos, temDesenhoAntigo, favorito` mais os campos originais do motor.
  `esquemaLigacao` nunca é devolvido (use `temDesenhoAntigo`).
- `GET /api/v2/motores/:id` -> `{ motor }`
- `POST /api/v2/motores` -> `{ motor }` (aceita `bobinagem` opcional)
- `PUT /api/v2/motores/:id` -> `{ motor }`
- `DELETE /api/v2/motores/:id` -> `{ ok: true }`

`fase` é numérico (1 ou 3); `faseTexto` guarda o texto original do banco.
Códigos: 400 `DADOS_INVALIDOS`, 403 (motor de outro usuário), 404.

**Catálogo de motores (função do app antigo, devolvida em 05/12/2026).** Quem tem o catálogo vê os motores
cadastrados por todas as contas: o admin e os planos em que o admin desligou "Vê apenas os próprios motores"
(`freeTier.canOnlySeeOwnMotors` / `paidTier.canOnlySeeOwnMotors` = `false`; no contexto, `permissoes.soMeusMotores`).
- Em `mostrar=todos`, `meus` traz os motores de todas as contas; `mostrar=meus` traz só os do usuário.
  A resposta ganha `meus.deTodos` (a lista inclui outras contas) e `meus.seus` (quantos são do usuário).
- Cada item ganha `seu` (true quando é do usuário). Motor de outra conta sai **sem** o `uid` do dono.
- `GET /api/v2/motores/:id` abre o motor de outra conta para quem tem o catálogo; `PUT` e `DELETE` continuam só do
  dono (ou admin). `POST /api/v2/favoritos` aceita favoritar o motor de outra conta.

### Acervo
- `GET /api/v2/acervo?q=&marca=&fase=&polos=&ranhuras=&favoritos=1&ordem=&pagina=&limite=` -> `{ total, itens, pagina, limite }` (ordem padrão: marca)
- `GET /api/v2/acervo/:id` (id estável `a_<16 hex>`) -> `{ motor }`
- `GET /api/v2/acervo/pacote/versao` -> `{ versao, total }`
- `GET /api/v2/acervo/pacote` -> `{ versao, total, motores }`, com `ETag: "<versao>"`
  (envie `If-None-Match` para receber 304) e gzip. A versão é `<seed>:<total>`, mais `:f<lote>` quando há fotos:
  gravar um lote novo de fotos muda a versão e o app baixa o pacote de novo.
- Cada ficha (lista, detalhe e pacote) traz `foto`: id da foto do motor ou `null`.

### Favoritos
- `GET /api/v2/favoritos` -> `{ motores:[ids], acervo:[ids] }`
- `POST /api/v2/favoritos` corpo `{tipo:'motor'|'acervo', id}` -> mesma resposta
- `DELETE /api/v2/favoritos/:tipo/:id` ou `DELETE /api/v2/favoritos?tipo=&id=` -> mesma resposta

### Arquivos
- `POST /api/v2/arquivos`
  `{ base64, mime: 'image/jpeg'|'image/png'|'application/pdf', nome, finalidade: 'motor-placa'|'motor-foto'|'motor-pdf'|'cliente-foto'|'logo'|'assinatura'|'documento' }`
  -> `{ id, url }`. O tipo é conferido pelos primeiros bytes (magic bytes). Limites: 6 MB imagem, 15 MB PDF.
  Erros: 400 `DADOS_INVALIDOS|MIME_INVALIDO|BASE64_INVALIDO`, 413 `ARQUIVO_GRANDE`, 503 `ARMAZENAMENTO_INDISPONIVEL`
  (Drive não configurado), 403 `PLANO_SEM_PERMISSAO`.
- `DELETE /api/v2/arquivos/:id` -> `{ ok: true }`. O `:id` é o `_id` do registro ou o `driveId`.
  Arquivo do app antigo (sem registro) só pode ser excluído se o usuário possuir um documento que referencie a URL
  (Motor, `Empresa.logo` ou `Client.fotos`); senão 403.

### Funções do plano pago e acessos por dia (04/12/2026)
Pedido do dono: o admin escolhe, função por função, o que é pago e quantos acessos por dia quem não paga ainda tem.
Tudo que o app faz entra na lista (menos conta, plano, ajuda e ajustes). Lista em `src/constants/recursos.js` (a mesma
do app, `src/core/permissoes/regrasRecursos.ts`), 40 funções:
- Motores: `abrirMotor`, `cadastrarMotores`, `editarMotores`, `excluirMotores`, `duplicarMotor`, `fotosMotor`,
  `historicoMotor`, `favoritos`, `exportar`.
- Acervo: `abrirFicha`, `adaptarFicha`, `esquemasParecidos`, `pedirFicha`.
- Desenhos e ligações: `desenhoPlanificado`, `desenhoCircular`, `esquemaEletrico`, `placaBornes`, `vista3d`,
  `esquemas` (a aba Ligação), `telaCheia`.
- PDF e documentos: `verPdf`, `gerarPdf`, `orcamento`, `laudo`, `recibo`, `garantia`, `assinatura`.
- Oficina: `receberMotor`, `registrarRetirada`, `clientes`, `itensFrequentes`, `funcionarios`.
- Calculadora: `calcular`, `fichaAvulsa`, `induzido`, `trocarTensao`, `fios`, `tabelaAwg`, `ajusteBancada`, `guiaMedidas`.

- `segue`: sem escolha salva, a função vale o mesmo modo de outra (a que já a cobria): `excluirMotores` e `fotosMotor`
  seguem `editarMotores`; `duplicarMotor` segue `cadastrarMotores`; as vistas do desenho, `telaCheia` e
  `esquemasParecidos` seguem `esquemas`; `fichaAvulsa` segue `calcular`. Ao atualizar, nada muda sem o admin querer.
- Excluir e fotos ficam independentes de editar: `DELETE /api/v2/motores/:id` confere `excluirMotores` (no plano
  gratuito vem do modo da função); `PUT` só com `fotosMotorUrls`/`fotoPlacaUrl` confere `fotosMotor` (403
  `RECURSO_PAGO` com `recurso` quando paga) em vez de `editarMotores`; o envio de foto de motor aceita quem pode pôr
  fotos.

- Cada função no plano gratuito fica `livre`, `pago` ou `limite` (N por dia, de 1 a 1000). Quem paga, quem está no
  teste grátis e o admin usam tudo, sem contar. Sem escolha do admin vale o que o app já fazia: PDF e documentos pagos,
  o resto livre.
- `GET /api/v2/me` ganhou `recursos`: `{ "<função>": { "modo": "livre|pago|limite", "porDia": 5, "usadosHoje": 2 } }`
  (`porDia` e `usadosHoje` só no modo `limite`). Para admin vem também `recursosPlanoGratis`, o que vale para quem não
  paga, para a tela do admin.
- `POST /api/v2/uso/:recurso`, corpo opcional `{ "item": "<id>" }`: o app pede antes de usar uma função com limite.
  Livre (ou quem paga): 200 `{ ok, modo: "livre" }`. Pago: 403 `RECURSO_PAGO`. Limite: conta e devolve 200
  `{ ok, modo: "limite", limite, usados }`; o mesmo `item` no mesmo dia não conta de novo (`jaContado: true`);
  acabou: 403 `LIMITE_DIARIO` com `limite` e `usados`. Função desconhecida: 400 `RECURSO_DESCONHECIDO`. A conta é
  atômica (não passa do limite com toques ao mesmo tempo) e o dia vira à meia-noite de Brasília.
- Coleção nova `usosdiarios` (`src/models/UsoDiario.js`): `{ uid, dia, recurso, total, itens }`, índice único
  `uid + dia + recurso`, apagada sozinha depois de 45 dias (TTL).

## 3. Limites do plano no servidor

Escritas na v2 e as rotas existentes de PDF/documentos agora verificam o plano:
- 403 `{ success:false, codigo:'PLANO_SEM_PERMISSAO', permissao:'<chave>' }`
- 403 `{ success:false, codigo:'LIMITE_MOTORES', maximo:<n> }`
- 429 `MUITAS_REQUISICOES` para o limite de taxa.

## 4. Comportamentos alterados nas rotas antigas (`/api`)

Formatos de resposta preservados. Mudanças:
- Todas as ~95 rotas passam pela verificação de identidade (veja seção 1); o `uid` de outro usuário gera 403.
- Chaves iniciadas por `$` e ids que não são texto retornam 400 (D-009). Buscas por texto escapam regex (D-128).
- Assinaturas: não é possível se dar premium; `POST /subscriptions/status` é só admin; o trial usa os dias definidos no servidor.
- Checkout do Stripe: preço e produto vêm do servidor (o `price` do cliente é descartado). O webhook segue com assinatura e corpo cru, sem token.
- `PUT /motors/:id` não transfere mais o motor para outro uid. Export (CSV etc.) só traz os motores do próprio usuário (D-010).
- `POST /config` só admin; o bloco `api` é ignorado (a menos que `CONFIG_PERMITE_API=1`).
- `GET/POST /config` ganhou o bloco opcional `offer` (oferta de assinatura do app 2.0, gravar só admin):
- `POST /config` grava cada bloco campo a campo: mandar só `freeTier.maxMotors` não apaga o resto do `freeTier`, e
  quem manda o bloco inteiro (app antigo) tem o mesmo resultado de antes. Bloco novo e opcional `freeFeatures`
  (`{ "gerarPdf": { "mode": "limite", "perDay": 3 } }`; inválido: 400 `RECURSOS_INVALIDOS`). Ele é espelhado no
  `freeTier` que o app 1.x lê (pago = `false`; livre ou por dia = `true`, porque o 1.x não conta o uso). Se o admin
  do app 1.x desligar uma permissão no `freeTier`, vale o desligado.
  `{ enabled, title (até 60), text (até 200), endsAt (data ou null), everyDays (0 a 30) }`. `everyDays` 0, o padrão,
  quer dizer "sempre que abrir o app" (o app espera no mínimo 4 h entre uma vez e outra); 1 a 30, a cada tantos dias.
  Documento antigo responde com a oferta desligada. O texto não muda o preço: o checkout continua com o preço do Stripe.
- PDFs: `/pdfs/render-html` exige login; as opções do cliente passam por lista branca, o Chromium roda sem JavaScript
  e só carrega `data:` e imagens do Google por https (anti-SSRF).
- HTML dos PDFs e SVG do esquema escapam texto do usuário (XSS).
- Em produção, erros 5xx não vazam `error.message` (use `ERROS_DETALHADOS=1` para depurar).
- Cabeçalhos de segurança, limite de taxa por IP e limite de corpo JSON por rota.
- Com `ARMAZENAMENTO=local` (só desenvolvimento), as funções de Drive das rotas antigas (miniatura do termo, foto do
  motor, PDF do motor, renomear e apagar PDF) gravam e apagam só em disco. Um id do Drive copiado de produção é
  ignorado; renomear muda só o nome no banco. Em produção nada muda.
- Backup diário das 3h (`backup.service.cjs`): no servidor Linux ele falhava todo dia, porque o `mongodump` padrão era
  um caminho do Windows, e cada falha gravava a URI do banco **com a senha** no `error.log`. Agora usa o `mongodump`
  do sistema (`MONGODUMP_PATH`), roda sem shell, gera um arquivo único `.archive.gz`, guarda a cópia no servidor por
  7 dias (pasta 0700) e nunca escreve usuário e senha do banco no log (o erro de conexão do Mongo também é limpo).
  `/api/admin/backup/*` exige admin.
- `PATCH /pdfs/:id/rename`: o nome é limpo no servidor (sem `\ / : * ? " < > |` nem caracteres de controle, espaços
  juntados, até 150 caracteres). Nome que fica vazio depois da limpeza responde 400, como antes.
- Etiquetas do motor (`tags`): o modelo sempre foi lista de texto, mas o app 1.x mandava objetos (`{label, bg, text}`),
  que o Mongo recusava. A v2 aceita só texto (até 30, de até 40 letras) e a busca de `/v2/motores` acha por elas.
  O PDF antigo do motor (`motorPDFHelper`, usado pelo 1.x) passou a ler os dois formatos, escapa o texto e não usa
  mais a cor vinda do cliente dentro do `style` (antes um `bg` malicioso entrava no CSS).

## 5. Rotas deixadas abertas

Públicas mesmo em `estrito`: `GET /api`, `GET /api/health`, `GET /api/config`, `GET /api/satellites/version`,
`GET /api/v2/app`, `GET /api/v2/midia/tipos-motor` (e as imagens `/<tipo>.jpg`), `POST /api/auth/google` (verifica o
ID token por conta própria) e `POST /api/stripe/webhook` (verifica a assinatura do Stripe).
Em `transicao`, todas as rotas antigas respondem sem token (com log `[AUTH:transicao]`), para o app antigo continuar funcionando.

## 6. Pendências conhecidas

- Login de funcionário com escopo por empresa (hoje só a permissão `soMeusMotores`).
- Links assinados para fotos (D-017) e rotação das credenciais do Drive (D-007): ações do dono.

## 7. Testes

`npm test` (`node --test --test-force-exit "test/*.test.js"`): 89 testes (19 novos em `test/loja-play.test.js`, banco `onze-motores-test-loja`), banco `onze-motores-test`, sem serviços externos.
Última execução: 05/12/2026, 65 de 65, contando os testes novos de funcionários e notificações do QA (os 4 de `test/motores-catalogo.test.js`, banco `onze-motores-test-catalogo`, cobrem o catálogo de motores; antes deles, o que confere que o admin, no modo estrito, ainda vê os pedidos de ficha de todos; os 3 anteriores cobrem as fotos servidas pela API; os 2 anteriores, o backup: senha fora do log e banco lido da URI; o mais novo cobre o `segue` das funções novas, fotos e excluir independentes de
editar e a contagem separada de cada vista do desenho; os 2 anteriores cobrem as funções do plano pago: validação, espelho no
`freeTier`, gravação campo a campo, contagem por dia, o mesmo item que não conta de novo, pago, livre, quem paga e admin).

## 8. Loja: Google Play, anúncios e exclusão de conta (branch `loja-play`)

Tudo aditivo: o Stripe e o app antigo seguem como estavam.

### Rotas novas
- `POST /api/v2/assinatura/google-play` (login). Corpo `{ productId, purchaseToken }`; o uid vem do token de login. O servidor
  consulta o Google (nunca confia no app), confere `obfuscatedExternalAccountId === sha256(uid)` (sha256 do uid, em hexadecimal),
  grava a assinatura e reconhece (acknowledge) a compra. Respostas: `200 { success, data: <assinatura, igual a GET /api/subscriptions/:uid> }`;
  `202 { success, pendente: true, data }` quando a compra está PENDENTE (Pix/boleto: guarda token->uid sem ativar; o RTDN ativa depois);
  400 `DADOS_INVALIDOS`/`COMPRA_INVALIDA`/`PRODUTO_DESCONHECIDO`; 403 `COMPRA_NAO_PERTENCE_A_CONTA`; 409 `COMPRA_DE_OUTRA_CONTA`;
  502 `GOOGLE_PLAY_FALHA`; 503 `GOOGLE_PLAY_NAO_CONFIGURADO`.
- `POST /api/google-play/rtdn?token=...` (público, Pub/Sub push `{ message: { data: base64 } }`). Sem `GOOGLE_PLAY_RTDN_TOKEN` 503; token errado 401;
  mensagem inválida 400; sucesso, teste e token desconhecido 204 (o desconhecido vai para o log WARN); falha do Google 500 (o Pub/Sub repete).
- Tarefa a cada 6 h (`server.js`, só com `GOOGLE_PLAY_SERVICE_ACCOUNT_FILE`): reconsulta as assinaturas da Play que vencem em até 24 h.
- `POST /api/v2/conta/excluir` (login) `{ confirmacao: "EXCLUIR" }` -> `200 { success, resumo, assinaturaPlayAtiva, assinaturaStripeAtiva }`.
  Admin não se exclui por aqui (400 `ADMIN_NAO_PODE_EXCLUIR`). Os recibos ficam, com o uid trocado por um código sem volta e `anonimizado: true`.
- `POST /api/public/pedido-exclusao` (público, 5 por hora por IP) `{ email, motivo? }` -> 201 `{ success, data: { id } }`.
- `GET /api/v2/admin/pedidos-exclusao` e `POST /api/v2/admin/pedidos-exclusao/:id/concluir` `{ apagarDados }` (admin).
  Sem usuário com aquele e-mail: status `nao-encontrado`; com usuário: `concluido` (e, com `apagarDados`, roda a exclusão e grava o `resumo`).
- Páginas HTML públicas, na raiz: `GET /privacidade`, `GET /termos`, `GET /excluir-conta` (+ `POST /excluir-conta`, formulário sem JavaScript) e
  `GET /app-ads.txt`. O texto vem de `src/legal/textosLegais.json` (hoje PROVISÓRIO: trocar pelo texto final do app).

### Mudanças em rotas existentes
- `GET /api/v2/app` ganhou `assinaturaPlay: { mensal, anual }` e `anuncios: { ativo, banner, intersticialMinutos, bannerId, intersticialId }`.
- 06/12/2026: `anuncios.intersticialUsos` = tela cheia a cada N usos de função no app novo (padrão 5; 0 = vai pelo tempo). O app antigo segue em `intersticialMinutos`.
- `GET /api/v2/me`: **`plano.mostrarAnuncios`** (boolean) = anúncios ligados e o usuário não é admin, não assina, não está em teste e não é
  funcionário de conta paga. Ficou dentro de `plano` para não mudar as chaves de topo.
- `POST /api/config` (admin) aceita os blocos `googlePlay` (`monthlyProductId`, `annualProductId`: `[a-z0-9._]`, 1 a 100) e
  `ads` (`enabled`, `banner`, `interstitialEveryMinutes` 0 ou 3 a 120, `interstitialEveryUses` 0 ou 2 a 50, `bannerUnitId`, `interstitialUnitId`: `ca-app-pub-<n>/<n>` ou vazio). Inválido: 400 `CONFIG_INVALIDA`.
- `Subscription` ganhou `provider` e `googlePlay`; `calcularEstadoPlano` não trata como trial quem tem `googlePlay.purchaseToken` (exceto compra pendente).

### O que o dono configura
1. Play Console > Configuração > Acesso à API: vincular um projeto do Google Cloud e criar uma conta de serviço; dar a ela as permissões
   "Ver informações do app e baixar relatórios em massa", "Ver dados financeiros" e "Gerenciar pedidos e assinaturas". Baixar o JSON.
2. Copiar o JSON para o servidor (fora do repositório, permissão 600) e definir `GOOGLE_PLAY_SERVICE_ACCOUNT_FILE=/caminho/arquivo.json`.
3. Google Cloud: ativar a API Google Play Android Developer, criar um tópico Pub/Sub e dar ao `google-play-developer-notifications@system.gserviceaccount.com`
   a função de publicador no tópico. Criar uma assinatura **push** para `https://api.onzemotores.com.br/api/google-play/rtdn?token=<segredo>`,
   definir `GOOGLE_PLAY_RTDN_TOKEN=<segredo>` e, na Play Console > Monetização > Configuração de monetização, informar o tópico.
   Enviar a notificação de teste e conferir 204 no log.
4. Criar na Play os produtos de assinatura (`onze_motores_mensal` e `onze_motores_anual`, ou outros ids e ajustar em `POST /api/config`).
5. AdMob: `ADMOB_APP_ADS_TXT=google.com, pub-XXXX, DIRECT, f08c47fec0942fa0` (use `\n` entre linhas) e ligar em `ads` do admin.
6. Reiniciar o servidor. Variáveis documentadas em `.env.example`.

## 9. Painel admin na web (branch `painel-admin`)

Página em `/painel-admin` (fora do `/api`), servida pela API, para configurar o app e ver os números sem o celular.
Usa as mesmas rotas da área admin do app (`/api/config`, `/api/admin/users`, `/api/satellites/esquema-pedidos`,
`/api/v2/admin/pedidos-exclusao`, `/api/v2/admin/google-play`, `/api/v2/motores`, `/api/v2/arquivos`...) e acrescenta as de
baixo. Tudo aditivo; o app não muda. Publicar e configurar: `DEPLOY.md`, seção 8.

Desde 2026-12-06 o painel é o feito em React (`painel-web/`, build em `painel-web/pronto/`), com a prévia dos desenhos do
motor no cadastro; o primeiro painel (pasta `painel-admin/`) saiu. `/painel-admin-novo` redireciona (301) para `/painel-admin`.

### Rotas novas
- `GET /api/painel/eu` (admin): `{ uid, nome, email, foto, dono, controleDeAcesso }` de quem entrou. Fica fora do `/api/v2`
  para não criar conta no primeiro acesso; sem token 401. Sem acesso, 403 `SEM_PERMISSAO` ("Este painel é só para a
  administração da Onze Motores.", nada é gravado). Só com `PAINEL_PEDIDOS_DE_ACESSO=1` (desligado desde 08/12/2026) os
  códigos são `PAINEL_AGUARDANDO` (virou pedido para o dono), `PAINEL_RECUSADO` ou `PAINEL_EMAIL_NAO_CONFIRMADO`.
- `GET /api/painel/acessos` (só o dono): `{ donos, pedidos, lista }` com os pedidos, liberados e recusados; `pedidos` diz se
  os pedidos de acesso estão ligados.
  `POST /api/painel/acessos { email }` libera um e-mail; `POST /api/painel/acessos/:id/liberar|recusar`;
  `DELETE /api/painel/acessos/:id` apaga (a próxima tentativa volta como pedido). Quem não é o dono recebe 403 `SO_DONO`.
- `POST /api/painel/usuarios/:uid/papel { admin: true|false }` (só o dono; sem o controle do painel, qualquer admin): dá ou
  tira o papel de administrador pela página do usuário (pedido do dono em 08/12/2026). Muda junto o `User.role` (o app lê
  dele) e o e-mail na lista de acesso (dar = liberado; tirar = recusado), e grava `User.papelMudanca { para, por, porUid,
  em }`. Travas: ninguém tira o próprio papel (`PROPRIO_PAPEL`), o e-mail do `.env` não sai (`E_DONO`), o último
  administrador não sai (`ULTIMO_ADMIN`), conta sem e-mail não vira admin com o controle ligado (`SEM_EMAIL`). A página do
  usuário (`GET /api/v2/admin/painel/usuarios/:uid`) passou a trazer `usuario.papelMudanca`, `acessoPainel { controle,
  dono, estado }` e `papel { podeMudar, eu }`.
- `GET /api/v2/admin/painel/resumo` (admin): números da visão geral (usuários e novos por dia, contas por situação, pagantes
  e receita mensal estimada com o preço de hoje, motores, fichas do acervo, pedidos, anúncios premiados e uso das funções).
- `GET /api/v2/admin/painel/motores?q=&dono=admin&uid=&pagina=&limite=` (admin): motores de todas as contas, mais recentes
  primeiro, com `foto` (a da placa ou, sem ela, a primeira foto do motor) e o dono `{ uid, nome, email, admin, eu }`. `q` busca em marca, modelo, potência, tensão e etiquetas (texto
  escapado); `limite` de 1 a 200 (padrão 50). Resposta `{ itens, total, pagina, limite }`.
- `GET /api/v2/admin/painel/motores/:id` (admin): o motor como está gravado (sem `esquemaLigacao`; avisa
  `temDesenhoAntigo`), para editar no painel. 400 id inválido, 404 não existe. O cadastro e a edição usam `POST`/`PUT
  /api/v2/motores` (o admin pode editar motor de outra conta; motor antigo sem bobinagem só muda os dados da placa).
- `GET /api/v2/admin/painel/usuarios/:uid` (admin): o usuário com assinatura, situação, motores, pedidos de ficha e uso de hoje.
- `GET /api/v2/admin/admob[?atualizar=1]` (admin): estado da conexão e, conectado, o ganho dos últimos 30 dias (hoje, 7 dias,
  mês, por dia e por formato), com 10 minutos de cache.
- `POST /api/v2/admin/admob/conectar` (admin, 10 por minuto) devolve `{ url }` da autorização na Google;
  `POST /api/v2/admin/admob/desconectar` (admin) apaga o token.
- `GET /api/admob/oauth` (público): volta da Google com `state` assinado pelo servidor (15 minutos, ligado ao admin que pediu).
  Redireciona para `/painel-admin/#/receita?admob=ok|cancelado|erro|expirou|negado|sem-refresh`.
- `GET /painel-admin/config.json` (público): `{ firebase: { apiKey, authDomain, projectId, appId } | null, tokenDeTeste }`.

### Quem é admin (`PAINEL_DONO_EMAIL`)
- Com `PAINEL_DONO_EMAIL` definido (e sempre em produção), admin é o dono mais os e-mails liberados no painel, com o e-mail
  confirmado no token. O `role` do banco deixa de valer para isso: um admin antigo fora da lista recebe 403 nas rotas de
  admin e, se entrar no painel, vira pedido. Em produção sem o dono no `.env`, ninguém é admin. Fora de produção e sem o
  dono, vale o `role` como antes (os testes antigos rodam assim).
- `req.user` ganhou `emailVerificado` (token Firebase com `email_verified`, ou JWT antigo com `prova`), `nome` e `foto`.

### Banco
- Coleção nova `acessospainel` (`AcessoPainel`): `{ email (único), estado: pendente|liberado|recusado, origem: pedido|manual,
  nome, foto, uid, tentativas, ultimaTentativaEm, decididoEm, decididoPor, ultimoAcessoEm }`. No máximo 200 pedidos
  pendentes guardados; tentar de novo só soma `tentativas`.
- Coleção nova `integracoes` (`Integracao`): `{ chave: "admob", segredo, conta, publisherId, moeda, fusoHorario, conectadoEm, conectadoPor }`.
  `segredo` (fora das consultas por padrão) é o refresh token cifrado com AES-256-GCM (chave derivada do `JWT_SECRET`), então o backup do banco não leva o token em texto.

## 10. Fotos e PDFs no banco, fora do Google Drive (dez/2026)

O armazenamento padrão passou a ser o próprio MongoDB (GridFS, balde `midia`), como as fotos do acervo. O app não muda.
Publicar e copiar os arquivos antigos: `DEPLOY.md`, seção 9.

- `POST /api/v2/arquivos` responde `{ id, url }` com `url = https://api.onzemotores.com.br/api/v2/midia/arquivo?id=<id>`
  (id de 32 caracteres hexadecimais, aleatório). Mesmas validações de antes (tipo pelo conteúdo, limites, permissão do plano).
- `GET /api/v2/midia/arquivo?id=<id>` (público): o arquivo com `Content-Type` real (JPEG, PNG, WebP ou PDF), `ETag`, cache
  de 1 ano (`immutable`), `nosniff` e `Content-Disposition: inline` com o nome. 404 para id inválido ou inexistente.
- `DELETE /api/v2/arquivos/:id`, as rotas antigas (miniatura de termo, PDF do motor, renomear PDF salvo) e a exclusão de
  conta usam o mesmo armazenamento. Id antigo do Drive é ignorado ao apagar: a cópia do Drive fica como reserva.
- Exclusão de conta: apaga também as fotos e PDFs citados nos documentos da pessoa (motores, clientes, logo, PDFs salvos,
  miniaturas de termo), menos os que outra conta ainda cita (ex.: motor duplicado no painel). Resumo ganhou
  `arquivosMantidosPorOutraConta`.
- Gerador de PDF: logo e anexo guardados no banco são lidos direto, sem sair para a rede.
- `ARMAZENAMENTO=drive` volta ao Drive; `ARMAZENAMENTO=local` (disco) continua só para desenvolvimento.
- Coleção nova `copiasdodrive`: anotação da cópia de cada arquivo do Drive (`_id` = id do Drive, `novoId`, `mime`, `tamanho`,
  `nome`, `trocas` com cada endereço trocado), usada para retomar e para desfazer.
