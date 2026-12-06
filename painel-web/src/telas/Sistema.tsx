/** Sistema (ADM-07 do app): manutenção, atualização obrigatória, versão mínima, assinatura pela Google Play e anúncios. */
import * as React from 'react';
import { RefreshCw, Wrench } from 'lucide-react';
import { lerConfig, salvarConfig } from '@/lib/api';
import { mensagemDeErro } from '@/lib/util';
import { useMudancasNaoSalvas } from '@/roteador';
import { Botao } from '@/components/ui/botao';
import { Bloco, Cartao, CartaoCorpo, CartaoTopo } from '@/components/ui/cartao';
import { Campo, soDigitos } from '@/components/ui/campo';
import { Aviso, Esqueleto, FalhaAoCarregar } from '@/components/ui/diversos';
import { LinhaInterruptor } from '@/components/ui/interruptor';
import { BarraSalvar, Cabecalho, Coluna, Grade } from '@/components/pagina';
import { abrirDialogo, avisar, confirmar } from '@/components/dialogos';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Config = any;

const VERSAO = /^\d+\.\d+(\.\d+)?$/;
const MAX_MENSAGEM = 300;
const PRODUTO = /^[a-z0-9._]{1,100}$/;
const BLOCO_ADMOB = /^ca-app-pub-\d+\/\d+$/;
/** Endereço que o AdMob chama quando alguém assiste ao anúncio premiado até o fim (verificação no servidor). */
const URL_RECOMPENSA = 'https://api.onzemotores.com.br/api/admob/recompensa';
const PRODUTOS_PADRAO = { mensal: 'onze_motores_mensal', anual: 'onze_motores_anual' };
const GERAL = ['maintenanceMode', 'forceUpdate', 'minVersion', 'blockMotorsForFree'] as const;
const ID_ERRO = 'Use o formato ca-app-pub-números/números, ou deixe vazio.';
const EXEMPLO_ID = 'ca-app-pub-0000000000000000/0000000000';

const inteiroEntre = (texto: string, min: number, max: number) => {
  const n = Number(String(texto).trim());
  return String(texto).trim() !== '' && Number.isInteger(n) && n >= min && n <= max;
};

const playDe = (c: Config) => ({
  monthlyProductId: (c.googlePlay?.monthlyProductId || PRODUTOS_PADRAO.mensal) as string,
  annualProductId: (c.googlePlay?.annualProductId || PRODUTOS_PADRAO.anual) as string,
});
const anunciosDe = (c: Config) => ({
  enabled: c.ads?.enabled === true,
  banner: c.ads?.banner !== false,
  interstitialEveryMinutes: String(c.ads?.interstitialEveryMinutes ?? 0),
  interstitialEveryUses: String(c.ads?.interstitialEveryUses ?? 5),
  bannerUnitId: (c.ads?.bannerUnitId ?? '') as string,
  interstitialUnitId: (c.ads?.interstitialUnitId ?? '') as string,
  rewardedEnabled: c.ads?.rewardedEnabled === true,
  rewardedPaidFunctions: c.ads?.rewardedPaidFunctions !== false,
  rewardedAdsPerUnlock: String(c.ads?.rewardedAdsPerUnlock ?? 3),
  rewardedMaxPerDay: String(c.ads?.rewardedMaxPerDay ?? 3),
  rewardedUnitId: (c.ads?.rewardedUnitId ?? '') as string,
});
type Geral = { maintenanceMode: boolean; maintenanceMessage: string; forceUpdate: boolean; minVersion: string; blockMotorsForFree: boolean; [k: string]: unknown };
const formDe = (c: Config) => ({ g: { ...c.general, maintenanceMessage: c.general.maintenanceMessage ?? '' } as Geral, gp: playDe(c), ad: anunciosDe(c) });
type Form = ReturnType<typeof formDe>;

function calcular(config: Config, f: Form) {
  const { g, gp, ad } = f;
  const servidorNovo = config.googlePlay !== undefined || config.ads !== undefined;
  const temPremiado = !!config.ads && config.ads.rewardedEnabled !== undefined;
  const mudouGeral = GERAL.some((k) => config.general[k] !== g[k]) || (config.general.maintenanceMessage ?? '').trim() !== (g.maintenanceMessage ?? '').trim();
  const playAntes = playDe(config);
  const anunciosAntes = anunciosDe(config);
  const mudouPlay = gp.monthlyProductId.trim() !== playAntes.monthlyProductId || gp.annualProductId.trim() !== playAntes.annualProductId;
  const mudouAnuncios = (Object.keys(ad) as Array<keyof typeof ad>).some((k) => String(ad[k]).trim() !== String(anunciosAntes[k]).trim());
  const minutos = Number(ad.interstitialEveryMinutes.trim() || '0');
  const usos = Number(ad.interstitialEveryUses.trim() || '0');
  const v = {
    versao: VERSAO.test(g.minVersion.trim()),
    mensagem: (g.maintenanceMessage ?? '').trim().length <= MAX_MENSAGEM,
    mensal: PRODUTO.test(gp.monthlyProductId.trim()),
    anual: PRODUTO.test(gp.annualProductId.trim()),
    minutos: Number.isInteger(minutos) && (minutos === 0 || (minutos >= 3 && minutos <= 120)),
    usos: Number.isInteger(usos) && (usos === 0 || (usos >= 2 && usos <= 50)),
    banner: !ad.bannerUnitId.trim() || BLOCO_ADMOB.test(ad.bannerUnitId.trim()),
    telaCheia: !ad.interstitialUnitId.trim() || BLOCO_ADMOB.test(ad.interstitialUnitId.trim()),
    porLiberacao: inteiroEntre(ad.rewardedAdsPerUnlock, 1, 10),
    maxPorDia: inteiroEntre(ad.rewardedMaxPerDay, 1, 20),
    premiadoId: !ad.rewardedUnitId.trim() || BLOCO_ADMOB.test(ad.rewardedUnitId.trim()),
    premiadoComBloco: !ad.rewardedEnabled || !!ad.rewardedUnitId.trim(),
  };
  const tudoOk = Object.values(v).every(Boolean);
  return { servidorNovo, temPremiado, mudouGeral, mudouPlay, mudouAnuncios, mudou: mudouGeral || mudouPlay || mudouAnuncios, minutos, usos, v, tudoOk, anunciosAntes };
}

export default function Sistema() {
  const [config, setConfig] = React.useState<Config | null>(null);
  const [f, setF] = React.useState<Form | null>(null);
  const [erro, setErro] = React.useState<string | null>(null);
  const [carregando, setCarregando] = React.useState(true);
  const [salvando, setSalvando] = React.useState(false);
  const [erroSalvar, setErroSalvar] = React.useState<string | null>(null);

  const carregar = React.useCallback(async () => {
    setCarregando(true);
    setErro(null);
    try {
      const c = await lerConfig();
      if (!c) throw new Error('O servidor não devolveu as configurações.');
      setConfig(c);
      setF(formDe(c));
    } catch (e) {
      setErro(mensagemDeErro(e));
    } finally {
      setCarregando(false);
    }
  }, []);
  React.useEffect(() => {
    carregar();
  }, [carregar]);

  const k = config && f ? calcular(config, f) : null;
  const ref = React.useRef({ k, salvando });
  ref.current = { k, salvando };
  useMudancasNaoSalvas(() => !!ref.current.k?.mudou && !ref.current.salvando);

  const mudarG = (p: Partial<Geral>) => setF((s) => (s ? { ...s, g: { ...s.g, ...p } } : s));
  const mudarGp = (p: Partial<Form['gp']>) => setF((s) => (s ? { ...s, gp: { ...s.gp, ...p } } : s));
  const mudarAd = (p: Partial<Form['ad']>) => setF((s) => (s ? { ...s, ad: { ...s.ad, ...p } } : s));

  async function salvar() {
    if (!config || !f || !k || !k.mudou || !k.tudoOk) return;
    const { g, gp, ad } = f;
    const efeitos: string[] = [];
    if (g.maintenanceMode && !config.general.maintenanceMode) efeitos.push('Ligar a manutenção impede o uso do app para todos os usuários.');
    if (g.forceUpdate && (!config.general.forceUpdate || g.minVersion !== config.general.minVersion))
      efeitos.push(`Quem estiver com versão abaixo de ${g.minVersion.trim()} será obrigado a atualizar.`);
    if (g.blockMotorsForFree && !config.general.blockMotorsForFree) efeitos.push('Usuários do plano gratuito deixam de usar os motores.');
    if (k.mudouPlay) efeitos.push('Os IDs dos planos precisam ser iguais aos das assinaturas criadas na Play Console; se não forem, ninguém consegue assinar.');
    if (ad.enabled && !k.anunciosAntes.enabled) efeitos.push('Quem usa o plano grátis passa a ver anúncios. Quem assina, está no teste ou é admin não vê.');
    if (ad.rewardedEnabled && !k.anunciosAntes.rewardedEnabled)
      efeitos.push(`Quem usa o plano grátis e travar numa função pode assistir a ${ad.rewardedAdsPerUnlock.trim()} anúncios até o fim para usar mais 1 vez.`);
    if (efeitos.length) {
      const ok = await abrirDialogo<boolean>({
        titulo: 'Confirmar mudança no sistema?',
        corpo: (
          <ul className="m-0 grid gap-1.5 pl-5 text-sm leading-6 text-texto2">
            {efeitos.map((e, i) => (
              <li key={i}>{e}</li>
            ))}
          </ul>
        ),
        botoes: [
          { texto: 'Voltar', valor: null },
          { texto: 'Salvar', valor: true, tipo: 'perigo-cheio' },
        ],
      });
      if (ok !== true) return;
    }
    setSalvando(true);
    setErroSalvar(null);
    try {
      const blocos: Record<string, unknown> = { general: { ...config.general, ...g, minVersion: g.minVersion.trim(), maintenanceMessage: (g.maintenanceMessage ?? '').trim() } };
      if (k.mudouPlay) blocos.googlePlay = { monthlyProductId: gp.monthlyProductId.trim(), annualProductId: gp.annualProductId.trim() };
      if (k.mudouAnuncios) {
        blocos.ads = {
          enabled: ad.enabled,
          banner: ad.banner,
          interstitialEveryMinutes: k.minutos,
          interstitialEveryUses: k.usos,
          bannerUnitId: ad.bannerUnitId.trim(),
          interstitialUnitId: ad.interstitialUnitId.trim(),
          rewardedEnabled: ad.rewardedEnabled,
          rewardedPaidFunctions: ad.rewardedPaidFunctions,
          rewardedAdsPerUnlock: Number(ad.rewardedAdsPerUnlock.trim()),
          rewardedMaxPerDay: Number(ad.rewardedMaxPerDay.trim()),
          rewardedUnitId: ad.rewardedUnitId.trim(),
        };
      }
      const resp = await salvarConfig(blocos);
      const novo = resp?.data;
      if (!novo) throw new Error('O servidor não confirmou o salvamento.');
      const faltou: string[] = [];
      if ((g.maintenanceMessage ?? '').trim() && novo.general.maintenanceMessage === undefined) faltou.push('a mensagem de manutenção');
      if ((k.mudouPlay && novo.googlePlay === undefined) || (k.mudouAnuncios && novo.ads === undefined)) faltou.push('a Google Play e os anúncios');
      else if (k.mudouAnuncios && novo.ads && novo.ads.rewardedEnabled === undefined) faltou.push('o anúncio premiado');
      setConfig(novo);
      setF(formDe(novo));
      setErroSalvar(faltou.length ? `O servidor ainda não guarda ${faltou.join(' nem ')}. O resto foi salvo.` : null);
      avisar('Configurações do sistema salvas.');
    } catch (e) {
      setErroSalvar(mensagemDeErro(e, 'Não foi possível salvar. Nada foi alterado.'));
    } finally {
      setSalvando(false);
    }
  }

  const topo = (
    <Cabecalho
      titulo="Sistema"
      texto="Manutenção, versão mínima, IDs da assinatura na Google Play e anúncios para quem usa o plano grátis."
      acoes={
        <Botao
          icone={<RefreshCw />}
          carregando={carregando && !!f}
          onClick={async () => {
            if (k?.mudou && !(await confirmar({ titulo: 'Descartar as mudanças?', texto: 'Atualizar lê de novo o que está salvo no servidor.', ok: 'Descartar', perigo: true }))) return;
            carregar();
          }}
        >
          Atualizar
        </Botao>
      }
    />
  );
  if (!f || !k || !config)
    return (
      <>
        {topo}
        {erro ? <FalhaAoCarregar mensagem={erro} tentar={carregar} /> : <Esqueleto linhas={10} />}
      </>
    );
  const { g, gp, ad } = f;

  return (
    <div className="animate-subir">
      {topo}
      {g.maintenanceMode ? (
        <Aviso tipo="alerta" icone={<Wrench className="size-[18px]" />} className="mb-4">
          A manutenção está ligada: ninguém usa o app enquanto estiver assim.
        </Aviso>
      ) : null}
      <Grade>
        <Coluna>
          <Cartao>
            <CartaoTopo titulo="Manutenção" />
            <LinhaInterruptor id="manutencao" titulo="Modo manutenção" texto="Impede o uso do app enquanto está ligado" ligado={g.maintenanceMode} aoMudar={(v) => mudarG({ maintenanceMode: v })} />
            <CartaoCorpo className="border-t border-borda">
              <Campo
                id="mensagem"
                rotulo="Mensagem na tela de manutenção (opcional)"
                linhas={3}
                max={MAX_MENSAGEM}
                valor={g.maintenanceMessage ?? ''}
                placeholder="Ex.: Voltamos às 14 h."
                ortografia
                erro={k.v.mensagem ? null : `Use até ${MAX_MENSAGEM} letras.`}
                ajuda="Em branco, o app diz que o servidor está sendo atualizado e pede para tentar em alguns minutos."
                aoDigitar={(v) => mudarG({ maintenanceMessage: v })}
              />
            </CartaoCorpo>
          </Cartao>
          <Cartao>
            <CartaoTopo titulo="Versão do app" />
            <LinhaInterruptor id="forcar" titulo="Exigir atualização" texto="Versões abaixo da mínima precisam atualizar" ligado={g.forceUpdate} aoMudar={(v) => mudarG({ forceUpdate: v })} />
            <CartaoCorpo className="border-t border-borda">
              <Campo
                className="max-w-[320px]"
                id="versao"
                rotulo="Versão mínima"
                valor={g.minVersion}
                placeholder="2.0.0"
                erro={k.v.versao ? null : 'Use o formato 2.0.0.'}
                aoDigitar={(v) => mudarG({ minVersion: v })}
              />
            </CartaoCorpo>
          </Cartao>
          <Cartao>
            <CartaoTopo titulo="Plano gratuito" />
            <LinhaInterruptor id="bloquear" titulo="Bloquear motores no gratuito" texto="Use só em emergência" ligado={g.blockMotorsForFree} aoMudar={(v) => mudarG({ blockMotorsForFree: v })} />
          </Cartao>
          <Bloco titulo="Assinatura pela Google Play">
            <div className="grid gap-4">
              <Campo
                id="idMensal"
                rotulo="ID do plano mensal"
                valor={gp.monthlyProductId}
                desabilitado={!k.servidorNovo}
                erro={k.v.mensal ? null : 'Use letras minúsculas, números, ponto e sublinhado.'}
                aoDigitar={(v) => mudarGp({ monthlyProductId: v })}
              />
              <Campo
                id="idAnual"
                rotulo="ID do plano anual"
                valor={gp.annualProductId}
                desabilitado={!k.servidorNovo}
                erro={k.v.anual ? null : 'Use letras minúsculas, números, ponto e sublinhado.'}
                ajuda="Iguais aos IDs das assinaturas na Play Console › Monetizar › Assinaturas. O preço é trocado em Planos e limites."
                aoDigitar={(v) => mudarGp({ annualProductId: v })}
              />
            </div>
          </Bloco>
        </Coluna>
        <Coluna>
          <Cartao>
            <CartaoTopo titulo="Anúncios no plano grátis" />
            <LinhaInterruptor
              id="anuncios"
              titulo="Mostrar anúncios"
              texto="Só para quem usa o plano grátis. Quem assina, está no teste ou é admin não vê."
              ligado={ad.enabled}
              desabilitado={!k.servidorNovo}
              aoMudar={(v) => mudarAd({ enabled: v })}
            />
            <div className="border-t border-borda">
              <LinhaInterruptor id="banner" titulo="Faixa acima das abas" texto="Banner pequeno no rodapé" ligado={ad.banner} desabilitado={!k.servidorNovo} aoMudar={(v) => mudarAd({ banner: v })} />
            </div>
            <CartaoCorpo className="grid gap-4 border-t border-borda">
              <Campo
                id="usos"
                rotulo="Anúncio de tela cheia a cada"
                unidade="usos"
                modo="numeric"
                filtro={soDigitos()}
                valor={ad.interstitialEveryUses}
                desabilitado={!k.servidorNovo}
                erro={k.v.usos ? null : 'Use 0 (vai pelo tempo) ou de 2 a 50 usos.'}
                ajuda="Conta cada uso de função (calcular, gerar PDF, abrir uma ficha...). Aparece na troca de tela depois do último uso, nunca no primeiro minuto. 0 = vai pelo tempo (campo abaixo)."
                aoDigitar={(v) => mudarAd({ interstitialEveryUses: v })}
              />
              <Campo
                id="minutos"
                rotulo="Por tempo: tela cheia a cada"
                unidade="minutos"
                modo="numeric"
                filtro={soDigitos()}
                valor={ad.interstitialEveryMinutes}
                desabilitado={!k.servidorNovo}
                erro={k.v.minutos ? null : 'Use 0 (sem tela cheia) ou de 3 a 120 minutos.'}
                ajuda="Vale no app antigo (até atualizar) e quando os usos acima estão em 0. Aparece só na troca de aba e nunca no primeiro minuto de uso. 0 = nunca."
                aoDigitar={(v) => mudarAd({ interstitialEveryMinutes: v })}
              />
              <Campo
                id="idBanner"
                rotulo="ID do bloco da faixa (AdMob)"
                valor={ad.bannerUnitId}
                placeholder={EXEMPLO_ID}
                desabilitado={!k.servidorNovo}
                erro={k.v.banner ? null : ID_ERRO}
                aoDigitar={(v) => mudarAd({ bannerUnitId: v })}
              />
              <Campo
                id="idTelaCheia"
                rotulo="ID do bloco de tela cheia (AdMob)"
                valor={ad.interstitialUnitId}
                placeholder={EXEMPLO_ID}
                desabilitado={!k.servidorNovo}
                erro={k.v.telaCheia ? null : ID_ERRO}
                ajuda="Vazio: aparecem os anúncios de teste da Google (sem receita), bons para conferir antes de ligar os de verdade."
                aoDigitar={(v) => mudarAd({ interstitialUnitId: v })}
              />
            </CartaoCorpo>
          </Cartao>
          <Cartao>
            <CartaoTopo titulo="Liberar função com anúncio" />
            <LinhaInterruptor
              id="premiado"
              titulo="Anúncio premiado"
              texto="Quem não paga e travou numa função assiste a anúncios até o fim e usa mais 1 vez. Vale mesmo com os outros anúncios desligados."
              ligado={ad.rewardedEnabled}
              desabilitado={!k.temPremiado}
              aoMudar={(v) => mudarAd({ rewardedEnabled: v })}
            />
            <div className="border-t border-borda">
              <LinhaInterruptor
                id="premiadoPagas"
                titulo="Também nas funções pagas"
                texto="Libera as que não têm uso grátis, não só as que acabaram o limite do dia"
                ligado={ad.rewardedPaidFunctions}
                desabilitado={!k.temPremiado}
                aoMudar={(v) => mudarAd({ rewardedPaidFunctions: v })}
              />
            </div>
            <CartaoCorpo className="grid gap-4 border-t border-borda">
              <div className="grid gap-4 sm:grid-cols-2">
                <Campo
                  id="porLiberacao"
                  rotulo="Anúncios para liberar 1 uso"
                  modo="numeric"
                  filtro={soDigitos()}
                  valor={ad.rewardedAdsPerUnlock}
                  desabilitado={!k.temPremiado}
                  erro={k.v.porLiberacao ? null : 'Use de 1 a 10.'}
                  aoDigitar={(v) => mudarAd({ rewardedAdsPerUnlock: v })}
                />
                <Campo
                  id="maxPorDia"
                  rotulo="Usos liberados por dia, no máximo"
                  modo="numeric"
                  filtro={soDigitos()}
                  valor={ad.rewardedMaxPerDay}
                  desabilitado={!k.temPremiado}
                  erro={k.v.maxPorDia ? null : 'Use de 1 a 20.'}
                  ajuda="Somando todas as funções, por pessoa."
                  aoDigitar={(v) => mudarAd({ rewardedMaxPerDay: v })}
                />
              </div>
              <Campo
                id="idPremiado"
                rotulo="ID do bloco premiado (AdMob)"
                valor={ad.rewardedUnitId}
                placeholder={EXEMPLO_ID}
                desabilitado={!k.temPremiado}
                erro={!k.v.premiadoId ? ID_ERRO : !k.v.premiadoComBloco ? 'Para ligar, ponha o ID do bloco premiado.' : null}
                ajuda={`Bloco do tipo Premiado, com a verificação no servidor ligada para ${URL_RECOMPENSA}. Só esse aviso da Google conta um anúncio.`}
                aoDigitar={(v) => mudarAd({ rewardedUnitId: v })}
              />
            </CartaoCorpo>
          </Cartao>
          {k.servidorNovo && !k.temPremiado ? <Aviso>O servidor ainda não tem o anúncio premiado. Atualize o servidor para mudar esses campos.</Aviso> : null}
          {!k.servidorNovo ? <Aviso>O servidor ainda não tem a Google Play e os anúncios. Atualize o servidor para mudar esses campos.</Aviso> : null}
        </Coluna>
      </Grade>
      {erroSalvar ? (
        <Aviso tipo="erro" className="mt-4">
          {erroSalvar}
        </Aviso>
      ) : null}
      {k.mudou ? (
        <BarraSalvar erro={!k.tudoOk} texto={k.tudoOk ? 'Há mudanças para salvar.' : 'Corrija os campos marcados para salvar.'}>
          <Botao
            tipo="texto"
            disabled={salvando}
            onClick={() => {
              setF(formDe(config));
              setErroSalvar(null);
            }}
          >
            Descartar
          </Botao>
          <Botao tipo="primario" disabled={!k.tudoOk} carregando={salvando} onClick={salvar}>
            {salvando ? 'Salvando…' : 'Salvar'}
          </Botao>
        </BarraSalvar>
      ) : null}
    </div>
  );
}
