# Rebobinagem: núcleo de cálculo e geometria de desenho

Biblioteca TypeScript pura (sem React, React Native, DOM, canvas nem APIs do Node) que porta o cálculo e o
desenho do protótipo HTML "Calculadora de rebobinagem de motores de indução". Só a UI faz cores, fontes e
toque; aqui saem números, textos técnicos e geometria.

Regra de ouro: **o protótipo é a referência**. Os testes `ouro-*` rodam o HTML dentro de um `vm` e comparam
número a número (veja "Testes").

## Mapa dos arquivos

| Arquivo | Conteúdo | Origem no protótipo |
|---|---|---|
| `tipos.ts`, `util.ts` | tipos comuns, `nf` (formato pt-BR sem `Intl`), `mdc`... | helpers |
| `awg.ts` | tabela AWG (fórmula), `escolherFio`, ocupação, ranhura útil, rendimento e fp | 727-761 |
| `enrolamento.ts` | `layoutTri`, `layoutMono`, `layoutMonoSpans`, `fatorEnrolamento`, equilíbrio, ramos | 764-834 |
| `ligacao.ts` | cabos e sequência de ligação (`ligacaoGrupos`) | 1128-1152 |
| `capacitor.ts` | leitura e frase do capacitor | 1196-1230 |
| `ficha.ts` | `calcularFicha` (ficha anotada) e `calcularConversao` | `calcFicha` |
| `acervo.ts` | registro do acervo → ficha, fios do acervo, `modificarMotor` | 2115-2241 |
| `referencia.ts` | `Referencias`: motores de mesmo núcleo, fio mais comum | 1686-1765 |
| `nucleo.ts` | `calcularNucleo` (calcCore), ajuste de bancada | 847-1010 |
| `induzido.ts` | `calcularInduzido` (indModel) | 2996-3394 |
| `legado.ts` | `lerMotorSalvo`, `lerRegistroAcervo` | novo |
| `geometria/` | 2D: planificado, circular, mapa, fechamentos, placa | `windSVG`, `circSVG`... |
| `tres-d/` | 3D: modelo + `projetar` (estator, enrolamento, induzido) | `e3*`, `w3*`, `i3*` |
| `index.ts` | barril (`geometria` e `tresD` como namespaces) | |

## Convenções

- Nomes públicos em pt-BR. Ranhuras e bobinas começam em 0; `b` pode passar de `Z` (use `% Z`).
- Fase: tri 0/1/2 = U/V/W; mono 0 = principal, 1 = auxiliar.
- `passo` é o "span" do protótipo: a ficha "1:x" vale `x - 1`.
- Nenhuma função lança exceção por dado ruim: devolvem `{ ok: false, codigo, erro }` (`ErroCalculo`).
  `erro` é a mesma mensagem do protótipo; `codigo` é estável para a UI.
- Avisos: `{ codigo, texto }`, com o texto idêntico ao do protótipo.
- Funções puras: nada de globais. A capa plástica do fio de poço (`ISO_PE` global do protótipo) é parâmetro.

### Nomes do protótipo → biblioteca

| Protótipo | Biblioteca | | Protótipo | Biblioteca |
|---|---|---|---|---|
| `coil.ph / sign / span / w / turns / grp` | `fase / sinal / passo / peso / espiras / grupo` | | `group.coils` | `grupo.bobinas` |
| `R.coils / groups` | `bobinas / grupos` | | `R.a / p2 / lig / V / f` | `ramos / polos / ligacao / tensao / frequencia` |
| `R.N / condSlot / phi` | `N / condRanhura / fluxo` | | `R.wire / wireAux` | `fio / fioAux` (`k,n,d,A` → `fios,awg,diametro,area`) |
| `R.occ / fill / As / Su` | `ocupacao / enchimento / areaRanhura / ranhuraUtil` | | `R.warn` | `avisos` |
| `I.D / L / Z / V` (core) | `diametro / pacote / ranhuras / tensao` | | `I.PkW / Ipl / kva` | `potenciaKW / corrente / potenciaKVA` |
| `I.wsel / wk` | `awgManual / fiosManual` | | `I.Bman / bt / hy` | `inducaoManual / larguraDente / alturaCoroa` |

## API (resumo)

```ts
calcularFicha(F: FichaEntrada): ResultadoFicha | ErroCalculo
calcularConversao(C: EntradaConversao): ResultadoConversao | ErroCalculo
calcularNucleo(I: EntradaNucleo, opcoes?: { referencias?: Referencias }): ResultadoNucleo | ErroCalculo
class Referencias { constructor(acervo: readonly RegistroAcervo[], opcoes?: OpcoesReferencias); static vazias(): Referencias }
ajusteDeBancada(amostras: readonly AmostraAjuste[], tipo: 'mono' | 'tri'): Record<string, AjusteInducao>
calcularInduzido(E: EntradaInduzido): ResultadoInduzido | ErroCalculo
modificarMotor(m: RegistroAcervo, q: ConsultaModificacao): ResultadoModificacao | ErroCalculo
lerMotorSalvo(m: MotorSalvo): LeituraMotor
lerRegistroAcervo(r: RegistroAcervo): LeituraMotor
```

`LeituraMotor = { ficha: FichaEntrada | null, fichaTexto, faltando: Faltante[], suposicoes: Suposicao[], resumo }`.
`ficha` é `null` quando `faltando` não está vazio (a tela mostra "Complete o cadastro", `campo` leva ao campo).

Fluxo típico: `lerMotorSalvo(motor)` → `calcularFicha(leitura.ficha)` → `desenharPlanificado(R)` /
`desenharCircular(R)` / `fechamento*` / `construirEnrolamento3D(R, ferro)` + `projetar(modelo, camera)`.

### Geometria 2D (`geometria/`)

Cada desenho devolve `{ largura, altura, primitivas, descricao }`. Primitivas: `linha`, `caminho` (comandos
M/L/A/Q/C/Z em números), `circulo`, `retangulo`, `poligono`, `texto`. Nunca há cor: cada primitiva tem uma chave
de estilo semântica (`EstiloGeo`) e ids opcionais `fase`, `grupo`, `bobina`, `ranhura`, `ponte` (os `data-ph/g/s/j`
do protótipo, para realce). Funções: `desenharPlanificado`, `desenharCircular` (+ `focoCircular`),
`desenharMapaRanhuras`, `desenharPlaca`/`placaTri`, `fechamentoTri`, `fechamentoTriSimples`, `fechamentoMono`,
`fechamentoGerador`, `desenharFechamento`. Textos longos viram dados (`titulo`, `texto`, `dicas`, `tabela`), não HTML.

### 3D (`tres-d/`)

O modelo é pré-calculado (vértices em `Float64Array` + primitivas com estilo, papel, fase, grupo, bobina) e não
depende da câmera. `projetar(modelo, camera, saida?)` devolve primitivas 2D ordenadas de trás para frente, com
descarte de faces de costas e reaproveitamento de buffers. Câmera: `{ giro, inclinacao, distancia?, zoom?,
largura, altura, panX?, panY?, giroEixo? }`. Construtores: `construirEstator3D`, `construirEnrolamento3D`,
`construirInduzido3D`. Fórmulas (guinada, arfagem, perspectiva `f = dist/(dist - z)`, luz) iguais às do protótipo.

## Tabela de fios: fonte única

A fórmula do protótipo é a única fonte: `d = 0,127 · 92^((36 − n)/39)` mm, área `π d²/4`, para AWG 6 a 40
(`TABELA_AWG`). `TABELA_FIOS` (−3 a 46) deriva da mesma fórmula, com as colunas derivadas (resistência, kg/km,
capacidade) calculadas.

Comparação com `src/utils/wireTable.ts` (que não foi alterado), AWG 6-40, diâmetro do cobre e seção:

- **AWG 11:** seção `4,45` mm² na tabela; a fórmula dá `4,17` (a tabela tem 4,45, que parece erro de digitação; o diâmetro 2,30 bate).
- **AWG 25 a 38:** a tabela arredonda o diâmetro a 2 casas (0,45; 0,40; 0,29; 0,25; 0,23; 0,14; 0,13; 0,11) e a seção
  herda o arredondamento: diferenças de 1% a 3,3% no diâmetro e até 5% na seção. É arredondamento, não erro.
- **AWG 0000:** diâmetro `11,86` na tabela; a fórmula (extrapolada) dá `11,68`.
- **Resistência:** a coluna `resistance` da tabela não é monótona (AWG 1 = 1,40 Ω/km e AWG 4 = 0,80 Ω/km, enquanto
  AWG 0 = 0,317 e AWG 5 = 1,01): valores de AWG 1 a 4 estão trocados ou errados. A biblioteca calcula a resistência.
- Nos demais AWG de 6 a 40 o diâmetro bate com a fórmula em menos de 1% e a seção em menos de 2%.

Recomendação: trocar `wireTable.ts` por `TABELA_FIOS`/`linhaTabela` ou corrigir os pontos acima.

## Decisões e peculiaridades do protótipo

Reproduzidas fielmente (para bater com o protótipo) ou corrigidas, sempre documentadas:

- **`ISO_PE` global:** no protótipo, depois de um cálculo de bomba submersa a capa plástica "vaza" para a próxima
  `calcFicha`. A biblioteca é pura: `calcularFicha` usa sempre 0; `calcularNucleo` recebe `fioComCapa`/`espessuraCapa`.
- **`fioDe` / `bancoFicha`:** `bancoFicha` força polos = 4 quando faltam, tensão 220 (tri) ou 127 (mono) e f = 60.
  `lerRegistroAcervo` reproduz isso e registra as `suposicoes`.
- **`fichaF` x `readFicha`:** o primeiro ignora corrente e medidas da ranhura que o segundo lê. A biblioteca usa o
  superconjunto (`readFicha`); para os registros do acervo o resultado é idêntico.
- **Trifásico usa só `es[0]`** (espiras iguais em todas as bobinas); `calcularFicha` redesenha silenciosamente com os
  passos do tipo quando os da ficha não batem (com aviso `passos_nao_batem`).
- **`layoutMono` exige ts ≥ 3; `layoutMonoSpans` aceita ts ≥ 2.**
- **Código morto não portado:** `capped`/`capNear` em `calcCore`, `fitWire`, ramos de texto inalcançáveis em `fechMono`,
  `boardSVG`.
- **Sem acervo (`Referencias.vazias()`):** o protótipo sempre tem o acervo embutido; sem ele a escolha do fio usa só os
  pesos de partida (o resultado pode diferir). `new Referencias(acervo, { desligar: true })` é o `REF.sem` do protótipo
  (ignora motores de referência mas mantém as estatísticas de fio).
- **Grupo vazio no circular:** o protótipo deixaria NaN; aqui `vazio: true`.
- **Guardas novas** (a tela do protótipo garantia): polos par ≥ 2, ranhuras inteiras, frequência > 0 → `faltam_dados_basicos`.

### `lerMotorSalvo`: suposições (todas registradas em `suposicoes`)

Texto livre do cadastro antigo → números. Onde há ambiguidade a leitura escolhida é registrada:

- **polos** = `2·⌊60·f / rpm⌋` (mínimo 2); sem rotação, `rotacao` entra em `faltando`.
- **passe** ("4-6-8"): lido como distância em ranhuras; se não fechar com o passo polar `Z/polos` (concêntrico termina em
  `ts−1`, de 2 em 2), tenta "1:x" (`x−1`). `d` no fim = camada dupla.
- **espiras** alinhadas com o passe; no trifásico com valores diferentes usa a média arredondada.
- **bitolaFio:** pares `NxAWG` (`x`, `×` ou `*`); bitolas misturadas viram um fio equivalente de mesma seção na bitola
  dominante; "26-27" são alternativas (usa a primeira).
- **potência:** cv por padrão; `hp`, `kw` e `kva` (kVA × 0,8 = kW, gerador); frações ("1/3").
- **voltagem:** grupos separados por `/`, primeiro número de cada; monofásico com razão 2:1 vira bivolt na menor tensão;
  senão usa a primeira. **frequência** padrão 60 Hz. **amperagem:** primeiro número.
- **ligação:** `paralelo` = 2 ramos (o cálculo volta a 1 ramo, com aviso, se os grupos não dividirem). **partida**
  monofásica = capacitor de partida. **Ranhuras** ausentes no mono = polos × maior passo; ou `canal N` do campo `area`.
- Diâmetro > 1000 mm e pacote > 2000 mm são descartados como erro de digitação. Se existir `bobinagem` (cadastro novo)
  ele sobrepõe os textos.

## Testes

```
npm test        # tsc -p tsconfig.test.json  e  node --test ".test-build/__tests__/*.test.js"
```

Os testes `ouro-*`, `tres-d`, `induzido` e `geometria` comparam com o protótipo. O caminho do HTML vem de
`PROTOTIPO_HTML` (padrão: o arquivo na Área de Trabalho); sem o arquivo esses testes são **pulados**. O HTML nunca é
alterado: o script é lido, cortado antes do código que liga a tela e executado com um DOM de mentira.

| Teste | Compara |
|---|---|
| `ouro-ficha` | `calcularFicha` x `calcFicha` nos 8216 motores: 6554 calculam e batem (campos, avisos e cada bobina); 1662 recusam com a mesma mensagem |
| `ouro-nucleo` | `calcularNucleo` x `calcCore`, ~3.900 casos (com acervo, sem acervo, sem copiar, bomba, gerador, original...) |
| `induzido` | `calcularInduzido` x `indModel` em ~20 mil combinações |
| `tres-d` | vértices do estator e do enrolamento, perspectiva, ordem de pintura, induzido |
| `geometria` | elementos dos SVG do protótipo em 276 motores e 36 casos montados à mão; nenhum desenho lança nos 6554 calculáveis |
| `unidades` | `nf`, AWG, parsers, layouts, leitores legados e a cadeia completa |

## Fora do escopo / por fazer

- Desenhos 2D do induzido (`indCorte`, `indCirc`, `indDev`): os dados estão em `ResultadoInduzido`, falta o gerador de
  primitivas.
- Lógica de tela (foco, animação, cotas passo a passo, chapas empilhadas, cache de quadro) fica para a UI.
- Persistência do ajuste de bancada (a biblioteca só calcula com `ajusteDeBancada`).
