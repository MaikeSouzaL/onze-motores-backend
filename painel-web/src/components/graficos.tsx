/**
 * Gráficos (Recharts) no tom neutro do painel: barras e áreas em cinza, o ponto em foco no laranja de ação.
 * As séries vêm do servidor como [{ dia: 'aaaa-mm-dd', n }].
 */
import * as React from 'react';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { dataCurta, diaDe, numero } from '@/lib/util';

export type Ponto = { dia: string; n: number };

function Dica({ active, payload, formatar }: { active?: boolean; payload?: Array<{ payload: Ponto }>; formatar: (n: number) => string }) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  return (
    <div className="rounded-lg border border-borda bg-superficie px-3 py-2 text-[13px] shadow-flutuante">
      <div className="text-mudo">{dataCurta(diaDe(p.dia))}</div>
      <div className="num font-medium text-texto">{formatar(Number(p.n) || 0)}</div>
    </div>
  );
}

const eixo = { fontSize: 11, fill: 'var(--mudo)' };

/** Barras por dia (30 dias). */
export function GraficoBarras({ serie, formatar = numero, rotulo, altura = 180 }: { serie: Ponto[] | undefined; formatar?: (n: number) => string; rotulo: string; altura?: number }) {
  const dados = React.useMemo(() => (serie ?? []).map((p) => ({ ...p, n: Number(p.n) || 0 })), [serie]);
  const [ativo, setAtivo] = React.useState<number | null>(null);
  const total = dados.reduce((a, p) => a + p.n, 0);
  return (
    <div role="img" aria-label={`${rotulo}: ${formatar(total)} no período`} className="w-full px-2 pt-4 pb-2" style={{ height: altura }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={dados} margin={{ top: 4, right: 12, bottom: 0, left: -12 }} onMouseLeave={() => setAtivo(null)}>
          <CartesianGrid vertical={false} stroke="var(--borda)" strokeDasharray="3 4" />
          <XAxis dataKey="dia" tickFormatter={(d) => dataCurta(diaDe(d))} tick={eixo} tickLine={false} axisLine={{ stroke: 'var(--borda)' }} interval="preserveStartEnd" minTickGap={28} />
          <YAxis allowDecimals={false} tick={eixo} tickLine={false} axisLine={false} width={44} tickFormatter={(n) => (formatar === numero ? numero(n) : '')} />
          <Tooltip cursor={{ fill: 'var(--superficie2)' }} content={<Dica formatar={formatar} />} isAnimationActive={false} />
          <Bar dataKey="n" radius={[3, 3, 0, 0]} maxBarSize={22} onMouseEnter={(_, i) => setAtivo(i)} isAnimationActive={false}>
            {dados.map((_, i) => (
              <Cell key={i} fill={ativo === i ? 'var(--acento)' : 'var(--grafico)'} fillOpacity={ativo === i ? 1 : 0.5} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Área por dia (ganho do AdMob). */
export function GraficoArea({ serie, formatar = numero, rotulo, altura = 200 }: { serie: Ponto[] | undefined; formatar?: (n: number) => string; rotulo: string; altura?: number }) {
  const dados = React.useMemo(() => (serie ?? []).map((p) => ({ ...p, n: Number(p.n) || 0 })), [serie]);
  const id = React.useId().replace(/:/g, '');
  return (
    <div role="img" aria-label={rotulo} className="w-full px-2 pt-4 pb-2" style={{ height: altura }}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={dados} margin={{ top: 4, right: 12, bottom: 0, left: -4 }}>
          <defs>
            <linearGradient id={`g${id}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--grafico)" stopOpacity={0.28} />
              <stop offset="100%" stopColor="var(--grafico)" stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke="var(--borda)" strokeDasharray="3 4" />
          <XAxis dataKey="dia" tickFormatter={(d) => dataCurta(diaDe(d))} tick={eixo} tickLine={false} axisLine={{ stroke: 'var(--borda)' }} interval="preserveStartEnd" minTickGap={28} />
          <YAxis tick={eixo} tickLine={false} axisLine={false} width={56} tickFormatter={(n) => formatar(n).replace(/,00$/, '')} />
          <Tooltip cursor={{ stroke: 'var(--borda-forte)' }} content={<Dica formatar={formatar} />} isAnimationActive={false} />
          <Area
            type="monotone"
            dataKey="n"
            stroke="var(--grafico)"
            strokeWidth={1.75}
            fill={`url(#g${id})`}
            activeDot={{ r: 4, fill: 'var(--acento)', stroke: 'var(--superficie)', strokeWidth: 2 }}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Linha mínima dentro de um número (tendência dos 30 dias). */
export function Faisca({ serie }: { serie: Ponto[] | undefined }) {
  const dados = React.useMemo(() => (serie ?? []).map((p) => ({ dia: p.dia, n: Number(p.n) || 0 })), [serie]);
  if (dados.length < 2) return null;
  return (
    <div className="h-9 w-full" aria-hidden>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={dados} margin={{ top: 2, right: 0, bottom: 0, left: 0 }}>
          <Area type="monotone" dataKey="n" stroke="var(--grafico)" strokeOpacity={0.7} strokeWidth={1.5} fill="var(--grafico)" fillOpacity={0.08} isAnimationActive={false} dot={false} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Barras horizontais: [{ rotulo, valor, texto }]. */
export function Ranking({ itens }: { itens: Array<{ rotulo: string; valor: number; texto?: string }> }) {
  const max = Math.max(1, ...itens.map((i) => i.valor || 0));
  return (
    <ul className="m-0 grid list-none gap-3 px-5 py-4">
      {itens.map((i, k) => (
        <li key={k} className="grid grid-cols-[minmax(0,1.3fr)_minmax(60px,1fr)_auto] items-center gap-3 text-sm max-[480px]:grid-cols-[minmax(0,1fr)_auto]">
          <span className="truncate text-texto2" title={i.rotulo}>
            {i.rotulo}
          </span>
          <span className="h-2 overflow-hidden rounded-full bg-superficie2 max-[480px]:col-span-2 max-[480px]:row-start-2">
            <span className="block h-full rounded-full bg-[var(--grafico)] opacity-60" style={{ width: `${Math.round(((i.valor || 0) / max) * 100)}%` }} />
          </span>
          <span className="num text-[13px] whitespace-nowrap text-texto">{i.texto ?? numero(i.valor)}</span>
        </li>
      ))}
    </ul>
  );
}
