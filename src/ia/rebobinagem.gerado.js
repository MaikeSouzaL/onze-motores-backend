// GERADO por scripts/ia/construirRebobinagem.mjs a partir de painel-web/src/rebobinagem. Não edite: rode npm run ia:rebobinagem.
// painel-web/src/rebobinagem/util.ts
/**
* Utilitários numéricos e de texto da biblioteca de rebobinagem.
* Sem dependências de React/RN/DOM. Porte de HTML:720-723 do protótipo.
*/
const DOIS_PI = Math.PI * 2;
/** Máximo divisor comum (HTML:722). */
function mdc(a, b) {
	while (b) {
		const t = a % b;
		a = b;
		b = t;
	}
	return a;
}
/** Cópia do `Math.max.apply` do protótipo sem estourar a pilha em listas grandes. */
function maximo(lista, vazio = -1e400) {
	let m = vazio;
	for (let i = 0; i < lista.length; i++) if (i === 0 || lista[i] > m) m = lista[i];
	return m;
}
/**
* Formata número no padrão pt-BR, igual ao `nf` do protótipo
* (`toLocaleString('pt-BR', {minimumFractionDigits:d, maximumFractionDigits:d})`),
* sem depender de `Intl` (o Hermes do Android pode não ter ICU completo).
* Arredonda "meio para longe do zero" sobre a representação decimal mais curta
* do número, que é o que o ICU do navegador faz. Valor não finito vira 0.
*/
function nf(v, casas = 0) {
	if (!isFinite(v)) v = 0;
	const negativo = v < 0 || v === 0 && 1 / v < 0;
	const abs = Math.abs(v);
	let s = String(abs);
	if (s.indexOf("e") >= 0) s = abs.toFixed(Math.min(100, casas + 3));
	const ponto = s.indexOf(".");
	let inteiro = ponto < 0 ? s : s.slice(0, ponto);
	let frac = ponto < 0 ? "" : s.slice(ponto + 1);
	while (frac.length < casas + 1) frac += "0";
	const proximo = frac.charCodeAt(casas) - 48;
	frac = frac.slice(0, casas);
	if (proximo >= 5) {
		let dig = (inteiro + frac).split("");
		let i = dig.length - 1;
		while (i >= 0) if (dig[i] === "9") {
			dig[i] = "0";
			i--;
		} else {
			dig[i] = String.fromCharCode(dig[i].charCodeAt(0) + 1);
			break;
		}
		if (i < 0) dig.unshift("1");
		const todo = dig.join("");
		inteiro = todo.slice(0, todo.length - casas);
		frac = todo.slice(todo.length - casas);
	}
	let g = "";
	for (let i = 0; i < inteiro.length; i++) {
		if (i > 0 && (inteiro.length - i) % 3 === 0) g += ".";
		g += inteiro[i];
	}
	return (negativo ? "-" : "") + g + (casas > 0 ? "," + frac : "");
}
/** Remove acentos e põe em minúsculas (`normT`, HTML:1925). */
function normalizarTexto(t) {
	return String(t == null ? "" : t).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}
/** Diâmetro do cobre pela fórmula do protótipo (vale para qualquer n, inclusive 0000 = -3). */
function diametroAwg(n) {
	return .127 * Math.pow(92, (36 - n) / 39);
}
function areaAwg(n) {
	const d = diametroAwg(n);
	return Math.PI * d * d / 4;
}
/** Tabela de cálculo (AWG 6 a 40), do mais grosso ao mais fino. Índice = awg − 6. */
const TABELA_AWG = (() => {
	const t = [];
	for (let n = 6; n <= 40; n++) {
		const d = diametroAwg(n);
		t.push({
			awg: n,
			diametro: d,
			area: Math.PI * d * d / 4
		});
	}
	return t;
})();
/** Linha da tabela para um AWG inteiro de 6 a 40, ou null. */
function fioAwg(n) {
	return n >= 6 && n <= 40 && Math.floor(n) === n ? TABELA_AWG[n - 6] : null;
}
/** Diâmetro do cobre em mm de um AWG (6 a 40); fora da faixa devolve 0 (como `(AWG[x-6]||{}).d||0`). */
function diametroDe(n) {
	const f = fioAwg(n);
	return f ? f.diametro : 0;
}
/** Fio mais fino que, em `k` fios em mão, ainda dá 96 % da seção `A` (HTML:728). */
function maisFino(A, k) {
	let best = null;
	for (let i = 0; i < TABELA_AWG.length; i++) {
		const w = TABELA_AWG[i];
		if (k * w.area >= A * .96) best = w;
		else break;
	}
	return best;
}
function novoFio(fios, w) {
	return {
		fios,
		awg: w.awg,
		diametro: w.diametro,
		area: fios * w.area,
		alternativas: []
	};
}
/**
* Escolhe o fio para uma seção de cobre `A` (mm²) (HTML:729-736).
* Prefere AWG 17 ou mais fino; devolve até 2 alternativas com outro número de fios.
*/
function escolherFio(A) {
	const opts = [];
	const ks = [
		1,
		2,
		3,
		4,
		6
	];
	for (let i = 0; i < ks.length; i++) {
		const w = maisFino(A, ks[i]);
		if (w) opts.push(novoFio(ks[i], w));
	}
	if (!opts.length) {
		const f = novoFio(6, TABELA_AWG[0]);
		f.muitoGrosso = true;
		return f;
	}
	let main = opts.find((o) => o.awg >= 17) || opts[opts.length - 1];
	if (main.fios === 1 && main.awg === 40 && A < TABELA_AWG[TABELA_AWG.length - 1].area * .6) main = {
		...main,
		muitoFino: true
	};
	const alts = opts.filter((o) => o !== main && o.fios <= 4 && o.awg >= 12 && o.awg <= 30 && o.fios !== main.fios).slice(0, 2);
	return {
		...main,
		alternativas: alts
	};
}
/** "2 × AWG 19" (HTML:737). */
function textoFio(w) {
	return w.texto || (w.fios > 1 ? w.fios + " × " : "") + "AWG " + w.awg;
}
/** Diâmetro do fio com o esmalte (grau 2), ou com a capa do fio de poço (HTML:742). */
function diametroIsolado(d, capaPE = 0) {
	return capaPE > 0 ? d + 2 * capaPE : d + .022 + .047 * Math.sqrt(d);
}
function limiteOcupacao(o) {
	return o >= .75 ? .8 : o >= .69 ? .76 : .66;
}
/** Espaço útil da ranhura para o cobre (HTML:744-749). `area` em mm². */
function ranhuraUtil(I, area) {
	if (!(area > 0)) return null;
	const tiso = I.tiso || 0;
	const t = tiso > 0 ? tiso : area < 90 ? .25 : area < 220 ? .3 : .35;
	const sb = I.sb || 0;
	const st = I.st || 0;
	const sh = I.sh || 0;
	let u;
	if (sb > 0 && st > 0 && sh > 0) u = area * .95 - t * (sb + 2 * Math.hypot(sh, (sb - st) / 2)) - st * (area < 220 ? 2 : 2.5);
	else u = area * .75;
	return {
		area,
		isolante: t,
		util: Math.max(u, area * .45)
	};
}
/** Rendimento e fator de potência típicos por potência em kW (HTML:757-761). */
function rendimentoFp(kW, mono) {
	const T = mono ? TIPICOS_MONO : TIPICOS_TRI;
	for (let i = 0; i < T.length; i++) if (kW <= T[i][0]) return {
		eta: T[i][1],
		pf: T[i][2]
	};
	return {
		eta: T[T.length - 1][1],
		pf: T[T.length - 1][2]
	};
}
const TIPICOS_MONO = [
	[
		.19,
		.52,
		.6
	],
	[
		.37,
		.58,
		.64
	],
	[
		.75,
		.64,
		.68
	],
	[
		1.5,
		.7,
		.74
	],
	[
		3,
		.74,
		.78
	],
	[
		1e9,
		.76,
		.8
	]
];
const TIPICOS_TRI = [
	[
		.19,
		.62,
		.66
	],
	[
		.37,
		.68,
		.7
	],
	[
		.75,
		.74,
		.74
	],
	[
		1.5,
		.79,
		.78
	],
	[
		3,
		.82,
		.8
	],
	[
		7.5,
		.86,
		.82
	],
	[
		15,
		.88,
		.84
	],
	[
		1e9,
		.9,
		.85
	]
];
const DENSIDADE_PADRAO = 5.5;
const ROTULOS_ZEROS = {
	[-3]: "0000",
	[-2]: "000",
	[-1]: "00"
};
/** Linha da tabela exportada para qualquer AWG (-3 = 0000 até 46). */
function linhaTabela(n) {
	const d = diametroAwg(n);
	const a = Math.PI * d * d / 4;
	return {
		rotulo: ROTULOS_ZEROS[n] || String(n),
		awg: n,
		diametro: d,
		diametroEsmaltado: diametroIsolado(d),
		secao: a,
		massaKgKm: a * 8.89,
		resistenciaOhmKm: 1e3 / (58 * a),
		correnteNominal: a * DENSIDADE_PADRAO
	};
}
(() => {
	const t = [];
	for (let n = -3; n <= 46; n++) t.push(linhaTabela(n));
	return t;
})();
/** Resistividade a 20 °C, Ω·mm²/m: cobre recozido (IACS) e alumínio de fio de enrolamento. */
const RESISTIVIDADE = {
	cobre: .01724,
	aluminio: .02826
};
// painel-web/src/rebobinagem/capacitor.ts
/** Lê "250 µF 110V", "2x(100uF) em série", "60 + 20 uF"... Devolve null se nada for reconhecido. */
function lerCapacitor(t, V) {
	const txt = String(t || "").trim();
	if (!txt) return null;
	const itens = [];
	txt.split(/\+|\s+e\s+/).forEach((x) => {
		const mu = x.match(/(\d+(?:[.,]\d+)?)(?:\s*(?:-|–|a)\s*(\d+(?:[.,]\d+)?))?\s*\(?\s*(?:µ|μ|u|m)\s*f/i);
		if (!mu) return;
		const nn = x.match(/(\d)\s*[x×X]\s*\(?\s*\d/);
		const mv = x.slice((mu.index || 0) + mu[0].length).match(/(\d{2,3})\s*v/i);
		itens.push({
			n: nn ? Math.max(1, Math.min(4, +nn[1])) : 1,
			uf: +mu[1].replace(",", "."),
			uf2: mu[2] ? +mu[2].replace(",", ".") : 0,
			v: mv ? +mv[1] : 0
		});
	});
	if (!itens.length) return null;
	const n = itens.reduce((a, x) => a + x.n, 0);
	const ufs = itens.map((x) => x.uf);
	const dois = itens.length > 1 && Math.max(...ufs) > 2 * Math.min(...ufs);
	let ligacao = "";
	if (itens.length === 1 && itens[0].n > 1) ligacao = /paral/i.test(txt) ? "P" : /s[ée]rie/i.test(txt) ? "S" : itens[0].v > 0 && V > 0 && itens[0].v * 1.5 < V ? "S" : "P";
	return {
		itens,
		n,
		ligacao,
		dois
	};
}
// painel-web/src/rebobinagem/enrolamento.ts
const FASE_FAIXA = [
	0,
	2,
	1,
	0,
	2,
	1
];
const SINAL_FAIXA = [
	1,
	-1,
	1,
	-1,
	1,
	-1
];
function erro(codigo, texto) {
	return {
		ok: false,
		codigo,
		erro: texto
	};
}
/** Trifásico: `p` é o número de pares de polos, `y` o passo, `irr` o caso irregular (HTML:764-787). */
function layoutTri(Z, p, tipo, y, irr) {
	const q = Z / (6 * p);
	const bobinas = [];
	const grupos = [];
	const grp = (fase, sinal) => {
		const g = {
			fase,
			sinal,
			bobinas: []
		};
		grupos.push(g);
		return g;
	};
	const add = (g, a, b, passo) => {
		g.bobinas.push(bobinas.length);
		bobinas.push({
			fase: g.fase,
			a,
			b,
			passo,
			sinal: g.sinal,
			peso: 1,
			grupo: grupos.length - 1
		});
	};
	const faixas = [
		[0, 0],
		[1, 2 * q],
		[2, 4 * q]
	];
	const qInt = Math.abs(q - Math.round(q)) < 1e-9;
	let tp = tipo;
	if (tp === "conc") for (let k = 0; k < p; k++) for (const o of faixas) {
		const g = grp(o[0], 1);
		const b0 = k * 6 * q + o[1];
		for (let i = 0; i < q; i++) add(g, b0 + q - 1 - i, b0 + 3 * q + i, 2 * q + 1 + 2 * i);
	}
	else if (tp === "imbc" && qInt) for (let k = 0; k < p; k++) for (const o of faixas) {
		const g = grp(o[0], 1);
		const b0 = k * 6 * q + o[1];
		for (let i = 0; i < q; i++) add(g, b0 + i, b0 + 3 * q + i, 3 * q);
	}
	else if (tp === "imb" && qInt) {
		if (q % 2 !== 0) tp = "imbc";
		for (let k = 0; k < p; k++) for (const o of faixas) if (q % 2 === 0) for (let h = 0; h < 2; h++) {
			const g = grp(o[0], h ? -1 : 1);
			const b0 = k * 6 * q + o[1] + h * 3 * q;
			for (let i = 0; i < q / 2; i++) add(g, b0 + q / 2 + i, b0 + 3 * q + i, 2.5 * q);
		}
		else {
			const g = grp(o[0], 1);
			const b0 = k * 6 * q + o[1];
			for (let i = 0; i < q; i++) add(g, b0 + i, b0 + 3 * q + i, 3 * q);
		}
	} else if (tp === "polos") for (let k = 0; k < p; k++) for (const o of faixas) for (let h = 0; h < 2; h++) {
		const g = grp(o[0], h ? -1 : 1);
		const b0 = k * 6 * q + o[1] + h * 3 * q;
		for (let i = 0; i < q / 2; i++) add(g, b0 + q - 1 - i, b0 + 3 * q + i, 2 * q + 1 + 2 * i);
	}
	else {
		tp = "dupla";
		let prev = -1;
		let g = null;
		if (irr) {
			const k3 = Math.round(Z / (2 * p));
			const b = Math.floor(k3 / 3);
			const pat = k3 % 3 === 1 ? [
				b + 1,
				b,
				b
			] : [
				b + 1,
				b + 1,
				b
			];
			let s = 0;
			for (let k = 0; k < 6 * p; k++) {
				const gg = grp(FASE_FAIXA[k % 6], SINAL_FAIXA[k % 6]);
				const n = pat[(Math.floor(k / 3) + k % 3) % 3];
				for (let i = 0; i < n; i++) add(gg, s + i, s + i + y, y);
				s += n;
			}
			return {
				bobinas,
				grupos,
				tipo: "dupla"
			};
		}
		for (let s = 0; s < Z; s++) {
			const th = (s * p * 360 / Z % 360 + 360) % 360;
			const belt = Math.floor(th / 60 + 1e-6) % 6;
			if (belt !== prev) {
				g = grp(FASE_FAIXA[belt], SINAL_FAIXA[belt]);
				prev = belt;
			}
			add(g, s, s + y, y);
		}
	}
	return {
		bobinas,
		grupos,
		tipo: tp
	};
}
/**
* Monofásico pelo núcleo (HTML:788-807): principal concêntrico `ts-1-2i` e auxiliar
* "livres" (a 90°) ou "iguais" (deslocado). `nmSel` = bobinas por grupo (0 = automático).
*/
function layoutMono(Z, p2, nmSel, auxMode, imb) {
	const ts = Z / p2;
	if (Math.abs(ts - Math.round(ts)) > 1e-9 || ts < 3) return erro("polar_nao_inteiro", "Com " + Z + " ranhuras e " + p2 + " polos o passo polar não fecha em número inteiro (ou é pequeno demais). Confira a contagem de ranhuras e o número de polos.");
	const nm = nmSel > 0 ? Math.min(nmSel, Math.floor(ts / 2)) : Math.max(1, Math.round(ts / 3));
	const fr = ts - 2 * nm;
	const modo = auxMode === "iguais" || fr < 1 ? "iguais" : "livres";
	const forcado = modo === "iguais" && auxMode !== "iguais";
	const spA = [];
	if (modo === "livres") for (let j = (fr % 2 === 0 ? fr / 2 : (fr + 1) / 2) - 1; j >= 0; j--) spA.push(2 * nm + 1 + 2 * j);
	else for (let i = 0; i < nm; i++) spA.push(ts - 1 - 2 * i);
	const sh = Math.floor(ts / 2);
	const na = spA.length;
	const bobinas = [];
	const grupos = [];
	const w = (s) => Math.sin(s / ts * Math.PI / 2);
	for (let k = 0; k < p2; k++) {
		const base = k * ts;
		const g = {
			fase: 0,
			sinal: k % 2 ? -1 : 1,
			bobinas: []
		};
		grupos.push(g);
		for (let i = 0; i < nm; i++) {
			const sp = ts - 1 - 2 * i;
			g.bobinas.push(bobinas.length);
			bobinas.push({
				fase: 0,
				a: base + i,
				b: base + ts - 1 - i,
				passo: sp,
				sinal: g.sinal,
				peso: w(sp),
				grupo: grupos.length - 1
			});
		}
	}
	const occM = {};
	bobinas.forEach((c) => {
		occM[c.a % Z] = true;
		occM[c.b % Z] = true;
	});
	for (let k = 0; k < p2; k++) {
		const base = k * ts;
		const g = {
			fase: 1,
			sinal: k % 2 ? -1 : 1,
			bobinas: []
		};
		grupos.push(g);
		for (let j = 0; j < na; j++) {
			const sp = spA[j];
			const sl = modo === "iguais" ? base + j + sh : base + ts - (sp + 1) / 2;
			g.bobinas.push(bobinas.length);
			bobinas.push({
				fase: 1,
				a: sl,
				b: sl + sp,
				passo: sp,
				sinal: g.sinal,
				peso: w(sp),
				grupo: grupos.length - 1,
				compartilhada: modo === "livres" && sp === ts,
				comPrincipal: !!(occM[sl % Z] || occM[(sl + sp) % Z])
			});
		}
	}
	if (imb) {
		grupos.forEach((g, gi) => {
			const base = gi % p2 * ts;
			const n = g.bobinas.length;
			g.bobinas.forEach((ci, i) => {
				const c = bobinas[ci];
				if (g.fase === 0) {
					c.a = base + i;
					c.passo = ts - nm;
				} else if (modo === "iguais") {
					c.a = base + i + sh;
					c.passo = ts - nm;
				} else {
					c.a = base + ts - nm - n + i;
					c.passo = 2 * nm + n;
				}
				c.b = c.a + c.passo;
				c.peso = 1;
				c.compartilhada = false;
				c.comPrincipal = false;
			});
		});
		const oM = {};
		const oA = {};
		bobinas.forEach((c) => {
			const o = c.fase ? oA : oM;
			o[c.a % Z] = (o[c.a % Z] || 0) + 1;
			o[c.b % Z] = (o[c.b % Z] || 0) + 1;
		});
		bobinas.forEach((c) => {
			if (c.fase === 1) {
				c.comPrincipal = !!(oM[c.a % Z] || oM[c.b % Z]);
				c.compartilhada = oA[c.a % Z] > 1 || oA[c.b % Z] > 1;
			}
		});
	}
	return {
		bobinas,
		grupos,
		ts,
		nm,
		na,
		modo,
		forcado,
		iguais: modo === "iguais",
		deslocamento: modo === "livres" ? ts / 2 : sh,
		graus: modo === "livres" ? 90 : sh / ts * 180
	};
}
/** Monofásico pela ficha, com os passos reais anotados (HTML:994-1009). */
function layoutMonoSpans(Z, p2, sm, sa) {
	const ts = Z / p2;
	if (Math.abs(ts - Math.round(ts)) > 1e-9 || ts < 2) return erro("polar_nao_inteiro", "Com " + Z + " ranhuras e " + p2 + " polos o passo polar não fecha em número inteiro. Confira ranhuras e polos.");
	const ruim = (l) => l.some((s) => (s - l[0]) % 2 !== 0);
	const grande = (l) => l.some((s) => s < 1 || s > ts);
	if (ruim(sm) || ruim(sa)) return erro("passos_paridade", "Num grupo concêntrico os passos vão de 2 em 2 (1:9, 1:7, 1:5, por exemplo). Confira os passos anotados.");
	if (grande(sm) || grande(sa)) return erro("passo_maior_polar", "Há passo maior que o passo polar, que aqui é 1:" + (ts + 1) + ". Confira os passos e o número de polos.");
	const lap = (l) => l.length > 1 && l.every((s) => s === l[0]);
	const fix = (v) => v < 0 ? v + Z : v;
	const ctr = (s) => (s - (ts - 1)) % 2 === 0 ? (ts - 1) / 2 : ts / 2;
	const lapM = lap(sm);
	const oM = lapM ? sm.map((s, i) => Math.floor((ts - 1) / 2 - s / 2 - (sm.length - 1) / 2 + 1e-9) + i) : sm.map((s) => ctr(sm[0]) - s / 2);
	const cm = lapM ? oM[0] + (sm.length - 1) / 2 + sm[0] / 2 : ctr(sm[0]);
	let oA;
	let ca;
	if (lap(sa)) {
		oA = sa.map((s, i) => Math.floor(cm + ts / 2 - s / 2 - (sa.length - 1) / 2 + 1e-9) + i);
		ca = oA[0] + (sa.length - 1) / 2 + sa[0] / 2;
	} else {
		ca = cm + ts / 2;
		if (((ca - sa[0] / 2) % 1 + 1) % 1 > 1e-9) ca -= .5;
		const cac = ca;
		oA = sa.map((s) => cac - s / 2);
	}
	const bobinas = [];
	const grupos = [];
	const sh = ca - cm;
	for (let k = 0; k < p2; k++) {
		const g = {
			fase: 0,
			sinal: k % 2 ? -1 : 1,
			bobinas: []
		};
		grupos.push(g);
		sm.forEach((s, i) => {
			const a = fix(k * ts + oM[i]);
			g.bobinas.push(bobinas.length);
			bobinas.push({
				fase: 0,
				a,
				b: a + s,
				passo: s,
				sinal: g.sinal,
				peso: 1,
				grupo: grupos.length - 1
			});
		});
	}
	const occM = {};
	const occA = {};
	bobinas.forEach((c) => {
		occM[c.a % Z] = 1;
		occM[c.b % Z] = 1;
	});
	for (let k = 0; k < p2; k++) {
		const g = {
			fase: 1,
			sinal: k % 2 ? -1 : 1,
			bobinas: []
		};
		grupos.push(g);
		sa.forEach((s, i) => {
			const a = fix(k * ts + oA[i]);
			g.bobinas.push(bobinas.length);
			bobinas.push({
				fase: 1,
				a,
				b: a + s,
				passo: s,
				sinal: g.sinal,
				peso: 1,
				grupo: grupos.length - 1,
				comPrincipal: !!(occM[a % Z] || occM[(a + s) % Z])
			});
			occA[a % Z] = (occA[a % Z] || 0) + 1;
			occA[(a + s) % Z] = (occA[(a + s) % Z] || 0) + 1;
		});
	}
	bobinas.forEach((c) => {
		if (c.fase === 1 && (occA[c.a % Z] > 1 || occA[c.b % Z] > 1)) c.compartilhada = true;
	});
	return {
		bobinas,
		grupos,
		ts,
		nm: sm.length,
		na: sa.length,
		deslocamento: sh,
		graus: sh / ts * 180,
		imbricadoPrincipal: lapM
	};
}
/** Fator de enrolamento da fase `fase` (HTML:808-813). `p` = pares de polos. */
function fatorEnrolamento(bobinas, fase, Z, p) {
	let re = 0;
	let im = 0;
	let sw = 0;
	for (let i = 0; i < bobinas.length; i++) {
		const c = bobinas[i];
		if (c.fase !== fase) continue;
		const ta = c.a * p * DOIS_PI / Z;
		const tb = c.b * p * DOIS_PI / Z;
		re += c.peso * c.sinal * (Math.cos(ta) - Math.cos(tb));
		im += c.peso * c.sinal * (Math.sin(ta) - Math.sin(tb));
		sw += c.peso;
	}
	return sw ? Math.hypot(re, im) / (2 * sw) : 0;
}
/** Equilíbrio entre as três fases: desvio dos 120° e dispersão do fator (HTML:816-820). */
function equilibrioFases(bobinas, Z, p) {
	const v = [
		0,
		1,
		2
	].map((h) => {
		let re = 0;
		let im = 0;
		let sw = 0;
		bobinas.forEach((c) => {
			if (c.fase !== h) return;
			const ta = c.a * p * DOIS_PI / Z;
			const tb = c.b * p * DOIS_PI / Z;
			const t = (c.espiras || 1) * c.sinal;
			re += t * (Math.cos(ta) - Math.cos(tb));
			im += t * (Math.sin(ta) - Math.sin(tb));
			sw += c.espiras || 1;
		});
		return {
			m: sw ? Math.hypot(re, im) / (2 * sw) : 0,
			a: Math.atan2(im, re) * 180 / Math.PI
		};
	});
	const df = (x, y) => ((x - y) % 360 + 540) % 360 - 180;
	const ds = [
		df(v[1].a, v[0].a),
		df(v[2].a, v[1].a),
		df(v[0].a, v[2].a)
	];
	const ms = v.map((x) => x.m);
	const mx = maximo(ms);
	return {
		desvio: maximo(ds.map((d) => Math.abs(Math.abs(d) - 120))),
		dispersao: mx ? (mx - Math.min(ms[0], ms[1], ms[2])) / mx : 1
	};
}
/** Confere o enrolamento irregular: devolve erro ou aviso (HTML:821-825). */
function conferirIrregular(lay, Z, p, p2) {
	const b = equilibrioFases(lay.bobinas, Z, p);
	if (lay.grupos.some((g) => !g.bobinas.length) || b.desvio > 8 || b.dispersao > .08) return { erro: erro("fases_desiguais", "Com " + Z + " ranhuras e " + p2 + " polos as três fases ficam desiguais demais para o motor funcionar bem. Confira a contagem de ranhuras e o número de polos.") };
	return { aviso: "Enrolamento irregular: com " + Z + " ranhuras e " + p2 + " polos os grupos alternam de tamanho e as fases não ficam idênticas (até " + nf(b.desvio, 1) + "° fora dos 120° e " + nf(b.dispersao * 100, 1) + " % de diferença entre elas). É o que essa combinação permite." };
}
/**
* Os grupos de uma fase (na ordem em volta do estator) que vão no ramo `b` de `ramos`: vizinhos (um bloco
* seguido) ou opostos (um a cada `ramos`, os que ficam de frente).
*/
function gruposDoRamo(grupos, ramos, b, distribuicao = "vizinhos") {
	if (distribuicao === "opostos") return grupos.filter((_, i) => i % ramos === b);
	const por = grupos.length / ramos;
	return grupos.slice(b * por, (b + 1) * por);
}
/** Os `a` ramos em paralelo de cada fase têm a mesma tensão induzida (tolerância de 2 %)? (HTML:826-834) */
function ramosEquilibrados(L, a, Z, p, distribuicao = "vizinhos") {
	for (let h = 0; h < 3; h++) {
		const gs = L.grupos.filter((g) => g.fase === h);
		if (!gs.length) continue;
		if (gs.length % a) return false;
		const bs = [];
		for (let b = 0; b < a; b++) {
			let re = 0;
			let im = 0;
			gruposDoRamo(gs, a, b, distribuicao).forEach((g) => g.bobinas.forEach((ci) => {
				const c = L.bobinas[ci];
				const ta = c.a * p * DOIS_PI / Z;
				const tb = c.b * p * DOIS_PI / Z;
				re += g.sinal * (Math.cos(ta) - Math.cos(tb));
				im += g.sinal * (Math.sin(ta) - Math.sin(tb));
			}));
			bs.push([re, im]);
		}
		const m0 = Math.hypot(bs[0][0], bs[0][1]);
		if (bs.some((v) => Math.hypot(v[0] - bs[0][0], v[1] - bs[0][1]) > m0 * .02)) return false;
	}
	return true;
}
// painel-web/src/rebobinagem/ficha.ts
/**
* Cálculo pela ficha anotada: o técnico informa passos, espiras e fio; a biblioteca
* monta o enrolamento, confere e devolve tudo o que os desenhos precisam.
* Porte de `calcFicha` (HTML:1010-1071) e `calcConv` (HTML:1074-1079).
*/
function falha$1(codigo, erro) {
	return {
		ok: false,
		codigo,
		erro
	};
}
function mk(n, k) {
	const w = fioAwg(n);
	return w ? {
		fios: k,
		awg: n,
		diametro: w.diametro,
		area: k * w.area,
		alternativas: []
	} : null;
}
/** Ordena por passo decrescente, de forma estável. */
function porPassoDecrescente(l) {
	return l.map((x, i) => ({
		x,
		i
	})).sort((u, v) => v.x.passo - u.x.passo || u.i - v.i).map((o) => o.x);
}
function emparelhar(sp, es, nome) {
	if (!sp.length) return falha$1("faltam_passos", "Informe os passos do " + nome + ", por exemplo 1:9, 1:7, 1:5.");
	if (!es.length) return falha$1("faltam_espiras", "Informe as espiras de cada bobina do " + nome + ".");
	if (es.some((x) => !(x > 0)) || es.length !== 1 && es.length !== sp.length) return falha$1("bobinas_incompletas", "Preencha o passo e as espiras de todas as bobinas do " + nome + ". O passo é o número depois do “1:”, e tem que ser 2 ou mais.");
	return { lista: porPassoDecrescente(sp.map((s, i) => ({
		passo: s,
		espiras: es.length === 1 ? es[0] : es[i]
	}))) };
}
const passoTexto = (s) => "1:" + (s + 1);
function passosDoPrincipalFase0(bobinas, grupoDe) {
	const set = [];
	bobinas.forEach((c) => {
		if (grupoDe(c) && set.indexOf(c.passo) < 0) set.push(c.passo);
	});
	return set.sort((u, v) => v - u);
}
/** Espiras por passo quando a lista acompanha os passos e não é toda igual (senão null: vale `espirasTri`). */
function espirasPorPasso(passos, lista) {
	if (!lista || lista.length < 2 || lista.length !== passos.length || lista.some((e) => !(e > 0))) return null;
	if (lista.every((e) => Math.round(e) === Math.round(lista[0]))) return null;
	const m = /* @__PURE__ */ new Map();
	passos.forEach((s, i) => {
		if (!m.has(s)) m.set(s, Math.round(lista[i]));
	});
	return m;
}
/**
* Passos e espiras do trifásico como a ficha guarda: passos sem repetição em ordem decrescente e, quando cada
* bobina tem as suas espiras, a lista na mesma ordem. `espirasTri` fica com as da bobina maior.
* Aceita uma espira só para todas ou uma por passo (na ordem em que os passos foram escritos).
*/
function paresTri(passos, espiras) {
	const ok = espiras.filter((e) => e > 0);
	const pares = [];
	passos.forEach((s, i) => {
		if (pares.some((x) => x[0] === s)) return;
		pares.push([s, espiras.length === passos.length ? espiras[i] : ok[0] ?? 0]);
	});
	pares.sort((x, y) => y[0] - x[0]);
	const lista = pares.map((x) => Math.round(x[1]));
	const espirasTri = lista.find((e) => e > 0) ?? Math.round(ok[0] ?? 0);
	const variam = lista.length > 1 && lista.every((e) => e > 0) && lista.some((e) => e !== lista[0]);
	return {
		passosTri: pares.map((x) => x[0]),
		espirasTri,
		...variam ? { espirasTriLista: lista } : {}
	};
}
/** Calcula o enrolamento a partir da ficha anotada. Nunca lança exceção. */
function calcularFicha(F) {
	const mono = F.tipo === "mono";
	const p2 = F.polos;
	const p = p2 / 2;
	const Z = F.ranhuras;
	const avisos = [];
	const av = (codigo, texto) => {
		avisos.push({
			codigo,
			texto
		});
	};
	if (!(Z > 0 && F.tensao > 0)) return falha$1("faltam_dados_basicos", "Preencha pelo menos ranhuras, polos e tensão.");
	if (!(p2 >= 2) || p2 % 2 !== 0 || Math.floor(p2) !== p2 || Math.floor(Z) !== Z || !(F.frequencia > 0)) return falha$1("faltam_dados_basicos", "Preencha pelo menos ranhuras, polos e tensão.");
	let lay;
	let tipo = "mono";
	let a;
	let y = 0;
	let lig = null;
	let pontas = 6;
	let p9d = false;
	let N;
	let condRanhura;
	let nc = 0;
	let espirasLista;
	let nm = 0;
	let na = 0;
	let ts = 0;
	let desl = 0;
	let graus = 0;
	let imb = false;
	if (mono) {
		const m = emparelhar(F.passosPrincipal, F.espirasPrincipal, "principal");
		if ("ok" in m) return m;
		const au = emparelhar(F.passosAux, F.espirasAux, "auxiliar");
		if ("ok" in au) return au;
		const l = layoutMonoSpans(Z, p2, m.lista.map((c) => c.passo), au.lista.map((c) => c.passo));
		if ("erro" in l) return l;
		l.grupos.forEach((g) => g.bobinas.forEach((ci, j) => {
			const c = l.bobinas[ci];
			const t = (g.fase ? au : m).lista[j].espiras;
			c.espiras = t;
			c.peso = t;
		}));
		lay = l;
		nm = l.nm;
		na = l.na;
		ts = l.ts;
		desl = l.deslocamento;
		graus = l.graus;
		imb = !!l.imbricadoPrincipal;
		a = F.bivolt && F.partida !== "rev" && F.saida !== 2 ? 2 : 1;
		N = m.lista.reduce((x, c) => x + c.espiras, 0) * p2 / a;
		condRanhura = m.lista[0].espiras;
		if (Math.abs(l.graus - 90) > 1) av("aux_fora_90", "Com esses passos o auxiliar fica a " + nf(l.graus) + "° elétricos do principal, não a 90°. É normal quando o número de ranhuras por polo é ímpar e os passos são iguais.");
	} else {
		if (Z % 3 !== 0) return falha$1("z_nao_div_3", "O número de ranhuras de um trifásico tem que dividir por 3. Confira a contagem.");
		const q = Z / (6 * p);
		const qi = Math.abs(q - Math.round(q)) < 1e-9;
		const qr = Math.round(q);
		const irr = Z / mdc(Z, p) % 3 !== 0 && Math.abs(Z / (2 * p) - Math.round(Z / (2 * p))) < 1e-9;
		if (Z / mdc(Z, p) % 3 !== 0 && !irr) return falha$1("tres_fases_impossivel", "Com " + Z + " ranhuras e " + p2 + " polos não dá para montar três fases iguais. Confira ranhuras e polos.");
		if (!(F.espirasTri > 0)) return falha$1("faltam_espiras_bobina", "Informe as espiras por bobina.");
		const us = F.passosTri;
		const tsl = Z / p2;
		const auto = qi ? qr % 2 === 0 ? "polos" : "conc" : "dupla";
		const so = (l) => passosDoPrincipalFase0(l.bobinas, (c) => c.fase === 0);
		y = us.length ? us[0] : Math.max(1, Math.round(tsl * 5 / 6));
		if (y > Math.floor(tsl)) y = Math.max(1, Math.floor(tsl));
		let t = F.camada;
		if (t === "auto") {
			t = auto;
			if (t !== "dupla" && us.length === 1 && so(layoutTri(Z, p, t, y, irr)).join() !== us.join()) t = qi && so(layoutTri(Z, p, "imb", y, irr)).join() === us.join() ? "imb" : qi && so(layoutTri(Z, p, "imbc", y, irr)).join() === us.join() ? "imbc" : "dupla";
		}
		if (t === "polos" && !(qi && qr % 2 === 0)) {
			av("camada_unica_polos", "Camada única por polos não fecha com essa combinação. Usei outro tipo.");
			t = qi ? "conc" : "dupla";
		}
		if (t === "conc" && !qi) {
			av("conc_fracionario", "Com ranhuras por polo e fase fracionárias só dá camada dupla.");
			t = "dupla";
		}
		const l = layoutTri(Z, p, t, y, irr);
		tipo = l.tipo || t;
		lay = l;
		const cnt = [
			0,
			1,
			2
		].map((h) => l.bobinas.filter((c) => c.fase === h).length);
		if (cnt[0] !== cnt[1] || cnt[1] !== cnt[2]) return falha$1("fases_nao_fecham", "A distribuição das fases não fecha por igual com essa combinação de ranhuras e polos.");
		if (us.length && tipo !== "dupla" && so(l).join() !== us.join()) av("passos_nao_batem", "Os passos da ficha (" + us.map(passoTexto).join(", ") + ") não batem com esse tipo de enrolamento, que dá " + so(l).map(passoTexto).join(", ") + ". Desenhei com os passos do tipo; confira a anotação ou troque o tipo de enrolamento.");
		if (irr) {
			const im = conferirIrregular(l, Z, p, p2);
			if ("erro" in im) return im.erro;
			av("irregular", im.aviso);
		}
		nc = F.espirasTri;
		const porPasso = espirasPorPasso(us, F.espirasTriLista);
		const variam = !!porPasso && so(l).every((s) => porPasso.has(s));
		if (porPasso && !variam) av("espiras_sem_passo", "As espiras de cada bobina não batem com os passos do desenho. Usei " + nf(nc) + " espiras em todas as bobinas.");
		l.bobinas.forEach((c) => {
			c.espiras = variam ? porPasso.get(c.passo) ?? nc : nc;
			if (variam) c.peso *= c.espiras;
		});
		if (variam) espirasLista = so(l).map((s) => porPasso.get(s) ?? nc);
		const gp = l.grupos.filter((g) => g.fase === 0).length;
		pontas = F.pontas;
		if (pontas === 90) {
			pontas = 9;
			p9d = true;
		}
		lig = pontas === 12 || p9d ? "D" : pontas === 9 ? "Y" : F.ligacao;
		a = pontas > 6 ? 2 : F.ramos;
		if (gp % a !== 0) {
			av("ramos_nao_dividem", "Com " + gp + " grupos por fase não dá para dividir em " + a + " ramos iguais. Desenhei com 1 ramo e 6 pontas.");
			a = 1;
			pontas = 6;
			p9d = false;
			lig = F.ligacao;
		} else if (a > 1 && !ramosEquilibrados(l, a, Z, p, F.distribuicao)) {
			av("ramos_desequilibrados", "Com esse enrolamento, " + a + " ramos em paralelo ficariam com tensões diferentes e haveria corrente circulando entre eles. Desenhei com 1 ramo" + (pontas > 6 ? " e 6 pontas" : "") + "; confira a anotação.");
			a = 1;
			if (pontas > 6) pontas = 6;
			p9d = false;
			lig = F.ligacao;
		}
		const fase0 = l.bobinas.filter((c) => c.fase === 0);
		N = fase0.reduce((s, c) => s + (c.espiras ?? nc), 0) / a;
		const maior = Math.max(...fase0.map((c) => c.espiras ?? nc));
		condRanhura = tipo === "dupla" ? 2 * maior : maior;
	}
	const kw = fatorEnrolamento(lay.bobinas, 0, Z, p);
	if (!(kw > .2)) return falha$1("kw_baixo", "Não consegui fechar o enrolamento com esses passos. Confira ranhuras, polos e passos.");
	const Vf = mono ? F.tensao : lig === "Y" ? F.tensao / Math.sqrt(3) : F.tensao;
	const phi = Vf * (mono ? .9 : .96) / (4.44 * F.frequencia * kw * N);
	const Bg = F.diametro > 0 && F.pacote > 0 ? phi * p / (F.diametro / 1e3 * (F.pacote / 1e3)) : null;
	const fio = mono ? mk(F.awgPrincipal, F.fiosPrincipal) : mk(F.awgTri, F.fiosTri);
	if (!fio) return falha$1("falta_bitola", "Informe a bitola do fio (AWG, de 6 a 40) anotada na ficha.");
	const fioAux = mono ? mk(F.awgAux, F.fiosAux) : void 0;
	const k3 = mono ? 1 : Math.sqrt(3);
	const kAl = F.aluminio ? RESISTIVIDADE.cobre / RESISTIVIDADE.aluminio : 1;
	const paraLinha = (x) => mono ? x : lig === "D" ? x * Math.sqrt(3) : x;
	const paraFase = (x) => mono ? x : lig === "D" ? x / Math.sqrt(3) : x;
	const estimar = (I) => {
		let e = {
			eta: .75,
			pf: .75
		};
		let k = 0;
		for (let i = 0; i < 3; i++) {
			k = k3 * F.tensao * I * e.eta * e.pf / 1e3;
			e = rendimentoFp(k, mono);
		}
		return k;
	};
	let IL;
	let kW;
	let base;
	if (F.corrente > 0) {
		IL = F.corrente;
		base = "placa";
		kW = F.potenciaKW > 0 ? F.potenciaKW : estimar(IL);
	} else if (F.potenciaKW > 0) {
		kW = F.potenciaKW;
		const e = rendimentoFp(kW, mono);
		IL = kW * 1e3 / (k3 * F.tensao * e.eta * e.pf);
		base = "potencia";
	} else {
		IL = paraLinha(5.5 * kAl * fio.area * a);
		kW = estimar(IL);
		base = "fio";
	}
	const If = paraFase(IL);
	const Ip = If / a;
	const J = Ip / fio.area;
	if (base !== "fio" && J > 7.5 * kAl) av("densidade_alta", "Com essa corrente o fio anotado trabalha a " + nf(J, 1) + " A/mm², acima do usual (" + (F.aluminio ? "2,5 a 4,5 no alumínio" : "4 a 7") + "). Confira a bitola, o número de fios em mão e a potência.");
	if (Bg != null && (Bg > 1 || Bg < .35)) av("inducao_fora", "A indução no entreferro deu " + nf(Bg, 2) + " T, fora do usual (0,5 a 0,9 T). Confira espiras, ligação, diâmetro e pacote.");
	let areaRanhura = 0;
	let ranhuraUtilR = void 0;
	let ocupacao;
	if (F.ranhuraFundo > 0 && F.ranhuraBoca > 0 && F.ranhuraAltura > 0) {
		const As = (F.ranhuraFundo + F.ranhuraBoca) / 2 * F.ranhuraAltura;
		const Su = ranhuraUtil({
			sb: F.ranhuraFundo,
			st: F.ranhuraBoca,
			sh: F.ranhuraAltura,
			tiso: 0
		}, As);
		const sq = (w) => w ? w.fios * diametroIsolado(w.diametro) * diametroIsolado(w.diametro) : 0;
		let occ;
		const util = Su.util;
		if (mono) {
			const mT = new Array(Z).fill(0);
			const aT = new Array(Z).fill(0);
			lay.bobinas.forEach((c) => {
				const t = c.fase ? aT : mT;
				t[c.a % Z] += c.espiras;
				t[c.b % Z] += c.espiras;
			});
			let mx = 0;
			for (let s = 0; s < Z; s++) mx = Math.max(mx, mT[s] * sq(fio) + aT[s] * sq(fioAux));
			occ = mx / util;
		} else occ = condRanhura * sq(fio) / util;
		areaRanhura = As;
		ranhuraUtilR = Su;
		ocupacao = occ;
		if (occ > .8) av("canal_nao_cabe", "Com esse fio e essas espiras o canal fica " + nf(occ * 100) + " % ocupado: não cabe. Use fio mais fino (com mais fios em mão, para manter o cobre) ou confira as medidas do canal.");
		else if (occ > .78) av("canal_apertado", "Canal apertado: " + nf(occ * 100) + " % ocupado. Entra com capricho e isolante fino; bem justo, o motor ventila pior e esquenta mais.");
	}
	const video = /^https?:\/\/[^\s<>"']+$/i.test(F.vid || "") && F.vid.length <= 300 ? F.vid : "";
	const R = {
		ok: true,
		mono,
		tipo,
		ramos: a,
		Z,
		polos: p2,
		avisos,
		origem: "ficha",
		kw,
		bobinas: lay.bobinas,
		grupos: lay.grupos,
		passoY: y,
		Vf,
		tensao: F.tensao,
		ligacao: lig,
		distribuicao: a > 1 && F.distribuicao === "opostos" ? "opostos" : "vizinhos",
		frequencia: F.frequencia,
		bivolt: mono && a === 2,
		partida: F.partida,
		...!mono && F.partidaTri && F.partidaTri !== "dir" ? { partidaTri: F.partidaTri } : {},
		...F.especial ? { especial: F.especial } : {},
		...F.especial === "2e" && F.polos2 ? { polos2: F.polos2 } : {},
		...F.aluminio ? { aluminio: true } : {},
		pontas,
		p9d,
		rede: F.rede,
		saida: F.saida,
		N,
		condRanhura,
		Bg,
		fluxo: phi,
		Bt: null,
		By: null,
		areaRanhura,
		enchimento: null,
		nome: F.nome || "",
		obs: F.obs || "",
		espirasBobina: nc,
		...espirasLista ? { espirasLista } : {},
		fio,
		IL,
		If,
		Ip,
		kW,
		base,
		J,
		video,
		capacitor: F.cap || ""
	};
	if (ranhuraUtilR) {
		R.ranhuraUtil = ranhuraUtilR;
		R.ocupacao = ocupacao;
	}
	if (mono) {
		R.fioAux = fioAux;
		R.principal = lay.grupos[0].bobinas.map((i) => lay.bobinas[i]);
		R.auxiliar = lay.grupos.find((g) => g.fase === 1).bobinas.map((i) => lay.bobinas[i]);
		R.nm = nm;
		R.na = na;
		R.modoAux = "ficha";
		R.imbricado = imb;
		R.iguais = false;
		R.ts = ts;
		R.deslocamento = desl;
		R.graus = graus;
		R.kwAux = fatorEnrolamento(lay.bobinas, 1, Z, p);
	}
	return R;
}
// painel-web/src/rebobinagem/acervo.ts
/**
* Acervo de motores do protótipo (8216 registros): registro → ficha → entrada do cálculo,
* fios do acervo e "modificar motor" (polos, tensão, frequência, potência).
* Porte de HTML:1717-1724, 2115-2166, 2168-2241 e 1958 do protótipo.
*/
const ehGerador = (m) => /gerador|alternador/i.test(m.a || "");
const ehVentilador = (m) => /ventilador dom/i.test(m.a || "");
const videoValido = (v) => typeof v === "string" && v.length <= 300 && /^https?:\/\/[^\s<>"']+$/i.test(v);
/** Ranhuras estimadas de um mono sem `z`: polos × maior passo do principal (HTML:1930). 0 se não der. */
function ranhurasEstimadas(m) {
	const e0 = m.e && m.e[0];
	if (!m.z && m.t === "m" && m.p && e0 && e0.ps && e0.ps.length) return m.p * maximo(e0.ps);
	return 0;
}
const diametroFioAcervo = (x) => x.length > 2 && x[2] ? x[2] : diametroDe(x[1]);
const soma$1 = (l, g) => l.reduce((s, x) => s + g(x), 0);
/** Seção total de cobre do enrolamento (mm²), HTML:2148. */
function areaFiosAcervo(e) {
	return soma$1(e && e.f || [], (x) => x[0] * Math.PI * diametroFioAcervo(x) * diametroFioAcervo(x) / 4);
}
/** Área isolada total (HTML:2149). */
function areaIsoladaAcervo(e) {
	return soma$1(e && e.f || [], (x) => {
		const d = diametroFioAcervo(x);
		return d ? x[0] * diametroIsolado(d) * diametroIsolado(d) : 0;
	});
}
/** Total de fios em mão, de 1 a 48 (HTML:2150). */
function fiosEmMaoAcervo(e) {
	return Math.max(1, Math.min(48, soma$1(e && e.f || [], (x) => x[0]) || 1));
}
/** Fio equivalente a uma seção `A`, perto de `k0` fios em mão (HTML:2151-2157). */
function fioParaSecao(A, k0, e, orcamento) {
	if (e && e.f && Math.abs(A / areaFiosAcervo(e) - 1) < .03) {
		let g = e.f[0];
		for (let i = 1; i < e.f.length; i++) if (e.f[i][0] > g[0]) g = e.f[i];
		return {
			original: true,
			fios: fiosEmMaoAcervo(e),
			awg: g[1],
			diametro: diametroFioAcervo(g),
			area: areaFiosAcervo(e),
			areaIsolada: areaIsoladaAcervo(e),
			alternativas: []
		};
	}
	let melhor = null;
	let melhorSc = 1e400;
	const pontua = (o) => Math.abs(o.area / A - 1) * 3 + (orcamento && o.areaIsolada > orcamento ? (o.areaIsolada / orcamento - 1) * 20 : 0) + (o.fios !== k0 ? .04 + Math.abs(Math.log(o.fios / k0)) * .05 : 0) + (o.fios - 1) * .004;
	const ks = [
		1,
		2,
		3,
		4,
		5,
		6,
		8,
		10,
		12,
		16,
		20,
		24,
		30,
		36,
		40,
		48
	];
	let achou = false;
	for (let ik = 0; ik < ks.length; ik++) {
		const k = ks[ik];
		for (let j = 0; j < TABELA_AWG.length; j++) {
			const x = TABELA_AWG[j];
			if (x.awg < 12 || k * x.area < A * .9 || k * x.area > A * 1.12) continue;
			achou = true;
			const o = {
				fios: k,
				awg: x.awg,
				diametro: x.diametro,
				area: k * x.area,
				areaIsolada: k * diametroIsolado(x.diametro) * diametroIsolado(x.diametro),
				alternativas: []
			};
			const sc = pontua(o);
			if (sc < melhorSc) {
				melhorSc = sc;
				melhor = o;
			}
		}
	}
	if (!achou) {
		const w = escolherFio(A);
		return w && !w.muitoGrosso ? {
			...w,
			areaIsolada: w.fios * diametroIsolado(w.diametro) * diametroIsolado(w.diametro)
		} : null;
	}
	return melhor;
}
/** O fio de um enrolamento do acervo como `Fio`; bitolas misturadas ficam como estão (HTML:1717-1723). */
function fioDoAcervo(e) {
	const f = e && e.f || [];
	if (!f.length || f.some((x) => !(x[0] >= 1) || !(x[1] >= 6 && x[1] <= 40) || x[2] > 0 && Math.abs(diametroDe(x[1]) / x[2] - 1) > .045)) return null;
	const g = {};
	f.forEach((x) => {
		g[x[1]] = (g[x[1]] || 0) + x[0];
	});
	const ns = Object.keys(g).map(Number).sort((a, b) => a - b);
	let k = 0;
	let A = 0;
	let iso = 0;
	ns.forEach((n) => {
		const x = TABELA_AWG[n - 6];
		k += g[n];
		A += g[n] * x.area;
		iso += g[n] * diametroIsolado(x.diametro) * diametroIsolado(x.diametro);
	});
	const dom = ns.slice().sort((a, b) => g[b] - g[a] || a - b)[0];
	const x = TABELA_AWG[dom - 6];
	if (ns.length === 1) return {
		fios: k,
		awg: x.awg,
		diametro: x.diametro,
		area: A,
		alternativas: []
	};
	return {
		fios: k,
		awg: x.awg,
		diametro: x.diametro,
		area: A,
		areaIsolada: iso,
		alternativas: [],
		misto: ns.map((n) => [g[n], n]),
		texto: ns.map((n) => (g[n] > 1 ? g[n] + " × " : "") + "AWG " + n).join(" + ")
	};
}
/** Passos em texto → spans: remove "1:", ignora ≤ 1 e subtrai 1 (HTML:2142). */
function lerPassosTexto(t) {
	const m = String(t || "").replace(/\b1\s*[:\-\/]\s*(?=\d)/g, " ").match(/\d+/g);
	return m ? m.map(Number).filter((x) => x > 1).map((x) => x - 1) : [];
}
/** Lista de inteiros de um texto (HTML:2142). */
function lerInteiros(t) {
	const m = String(t || "").match(/\d+/g);
	return m ? m.map(Number) : [];
}
function num(x) {
	const v = parseFloat(String(x == null ? "" : x).replace(",", "."));
	return isFinite(v) ? v : 0;
}
/**
* Passos e espiras do trifásico em texto: "30" vale para todas as bobinas; "30, 28, 26" com três passos dá as
* espiras de cada bobina, na ordem em que os passos foram escritos.
*/
function paresTriTexto(tp, xTe) {
	const es = lerInteiros(xTe);
	return paresTri(tp, tp.length > 1 && es.length === tp.length ? es : [Math.round(num(xTe))]);
}
/** Converte a ficha em texto para a entrada numérica de `calcularFicha` (`fichaF`/`readFicha`). */
function fichaTextoParaEntrada(o) {
	const tp = lerPassosTexto(o.xTp);
	return {
		nome: String(o.xNome || "").trim(),
		obs: String(o.xObs || "").trim(),
		vid: String(o.xVid || "").trim(),
		cap: String(o.xCap || "").trim(),
		tipo: o.xtipo === "tri" ? "tri" : "mono",
		ranhuras: Math.round(num(o.xZ)),
		polos: +o.xPolos,
		tensao: num(o.xV),
		frequencia: +(o.xf || 60),
		potenciaKW: num(o.xP) * .7355,
		corrente: num(o.xI),
		diametro: num(o.xD),
		pacote: num(o.xL),
		ranhuraFundo: num(o.xsb),
		ranhuraBoca: num(o.xst),
		ranhuraAltura: num(o.xsh),
		passosPrincipal: lerPassosTexto(o.xMp),
		espirasPrincipal: lerInteiros(o.xMe),
		awgPrincipal: Math.round(num(o.xMawg)),
		fiosPrincipal: +(o.xMk || 1),
		passosAux: lerPassosTexto(o.xAp),
		espirasAux: lerInteiros(o.xAe),
		awgAux: Math.round(num(o.xAawg)),
		fiosAux: +(o.xAk || 1),
		partida: o.xPartida || "cp",
		bivolt: !!o.xBivolt,
		rede: o.xRede || "fn",
		saida: +(o.xSaida || 6),
		...paresTriTexto(tp, o.xTe),
		awgTri: Math.round(num(o.xTawg)),
		fiosTri: +(o.xTk || 1),
		camada: o.xTcam || "auto",
		ramos: +(o.xTa || 1),
		ligacao: o.xLig || "D",
		pontas: +(o.xPontas || 6),
		...o.xDist === "opostos" ? { distribuicao: "opostos" } : {},
		...o.xtipo === "tri" && [
			"yd",
			"sp",
			"pw",
			"soft",
			"inv"
		].includes(String(o.xPartidaTri)) ? { partidaTri: o.xPartidaTri } : {},
		...[
			"dc",
			"dv",
			"2e",
			"st",
			"ps"
		].includes(String(o.xEspecial)) ? { especial: o.xEspecial } : {},
		...o.xEspecial === "2e" && +(o.xPolos2 || 0) >= 2 ? { polos2: Math.round(+o.xPolos2) } : {},
		...o.xAl === "1" ? { aluminio: true } : {}
	};
}
/** Lista de tensões (números de 2 a 4 dígitos) de um texto como "110/220V" (HTML:2158). */
function listaTensoes(v) {
	return (String(v || "").match(/\d{2,4}/g) || []).map(Number);
}
/**
* Registro do acervo → ficha em texto (`bancoFicha`, HTML:2115-2133).
* Atenção: força polos = 4 quando faltam/ inválidos, tensão 220 (tri) ou 127 (mono) quando
* faltam e frequência 60 quando não é 50; use `lerRegistroAcervo` para saber o que foi suposto.
*/
function registroParaFichaTexto(m) {
	const ee = m.e || [];
	const P = ee.find((e) => e.n === "prin") || ee[0] || {};
	const A = ee.find((e) => e.n === "auxi") || (m.t === "m" ? ee.find((e) => e.n === "exci") : void 0);
	const tri = m.t === "t" || !A && m.t !== "m";
	const v = listaTensoes(m.v);
	const fio = (e) => {
		const f = e && e.f || [];
		if (!f.length) return [null, 1];
		const k = f.reduce((s, x) => s + x[0], 0);
		let aw = f[0];
		for (let i = 1; i < f.length; i++) if (f[i][0] > aw[0]) aw = f[i];
		return [aw[1], Math.max(1, Math.min(48, k))];
	};
	const fp = fio(P);
	const fa = fio(A);
	const fTxt = (e) => (e && e.f || []).map((x) => x[0] + "x" + (x.length > 2 ? x[2] + " mm" : x[1])).join("+");
	const ps = (e) => (e && e.ps || []).map((x) => "1:" + x).join(", ");
	const cvTxt = () => nf(m.cv, m.cv < 1 ? 2 : 1);
	const obs = [
		ehGerador(m) ? "GERADOR: o desenho vale para a bobina principal" + (m.t === "m" ? "; o auxiliar é a excitação (vai ao regulador)" : "") + ". Ignore capacitor e rede" : "Do banco de motores" + (m.cod ? ", código " + m.cod : ""),
		"fio original " + fTxt(P) + (A ? " / aux. " + fTxt(A) : ""),
		m.cap && "capacitor " + m.cap
	].filter(Boolean).join("; ");
	const nomePot = (m.cvt || m.cv && cvTxt()) && (m.cvt && /hp|cv|kva|kw/i.test(m.cvt) ? m.cvt : (m.cvt || cvTxt()) + " cv");
	const o = {
		xtipo: tri ? "tri" : "mono",
		xNome: [
			m.m,
			nomePot,
			m.p && m.p + " polos",
			m.c
		].filter(Boolean).join(" "),
		xObs: obs.slice(0, 160),
		xZ: String(m.z || m.ze || ranhurasEstimadas(m) || ""),
		xPolos: String([
			2,
			4,
			6,
			8,
			10,
			12
		].indexOf(m.p) >= 0 ? m.p : 4),
		xV: String(v[0] || (tri ? 220 : 127)),
		xf: m.hz === 50 ? "50" : "60",
		xP: m.cv ? String(m.cv) : "",
		xI: "",
		xD: m.di ? String(m.di) : "",
		xL: m.l ? String(m.l) : "",
		xVid: videoValido(m.vid) ? m.vid : "",
		xsb: "",
		xst: "",
		xsh: "",
		xCap: !tri && m.cap ? String(m.cap).slice(0, 80) : ""
	};
	if (tri) {
		const lg = String(P.lg || "");
		const np = (lg.match(/(\d+)\s*(?:x|ramos)/) || [])[1];
		Object.assign(o, {
			xTp: ps(P),
			xTe: String((P.es || [])[0] || ""),
			xTawg: fp[0] ? String(fp[0]) : "",
			xTk: String(fp[1]),
			xTcam: P.cm === "dupla" ? "dupla" : "auto",
			xTa: np ? String(np) : /paral/.test(lg) ? "2" : "1",
			xLig: /^estrela/.test(lg) && v.length === 1 ? "Y" : "D",
			xPontas: v.length >= 3 ? "12" : "6"
		});
	} else {
		const cap = String(m.cap || "");
		const apl = normalizarTexto(m.a);
		Object.assign(o, {
			xMp: ps(P),
			xMe: (P.es || []).join(", "),
			xMawg: fp[0] ? String(fp[0]) : "",
			xMk: String(fp[1]),
			xAp: ps(A),
			xAe: A ? (A.es || []).join(", ") : "",
			xAawg: fa[0] ? String(fa[0]) : "",
			xAk: String(fa[1]),
			xPartida: /perman/.test(apl) ? "psc" : !cap || /^sem/i.test(cap) ? "fd" : (lerCapacitor(cap, 0) || { dois: false }).dois ? "c2" : "cp",
			xRede: "fn",
			xSaida: v.length > 1 ? "6" : "4",
			xBivolt: v.length > 1
		});
	}
	return o;
}
// painel-web/src/rebobinagem/referencia.ts
/**
* Referências do acervo para o cálculo pelo núcleo: motores de mesmo núcleo, fios mais
* comuns de fábrica e proporção do auxiliar.
* Porte de HTML:1686-1764 do protótipo. O acervo é injetado: sem ele (`Referencias.vazias()`)
* o cálculo segue só pela física, como o protótipo faz quando o banco não veio junto.
*/
/** Peso de partida por número de fios em mão, para quando o banco não veio junto (HTML:1687). */
const FIO_B = [
	0,
	3,
	1.8,
	.8,
	.5,
	.25,
	.2,
	.1,
	.1
];
const RANHURAS_USUAIS = [
	12,
	16,
	18,
	24,
	27,
	30,
	32,
	36,
	40,
	42,
	44,
	45,
	48,
	54,
	60,
	72,
	84,
	90,
	96
];
var Referencias = class Referencias {
	opcoes;
	acervo;
	_moda = null;
	_indice = null;
	_chave = "";
	_geo = [];
	_motor = /* @__PURE__ */ new Map();
	constructor(acervo, opcoes = {}) {
		this.acervo = acervo;
		this.opcoes = opcoes;
	}
	/** Sem acervo: nenhuma referência, fios escolhidos só pelos pesos de partida. */
	static vazias(opcoes = {}) {
		return new Referencias([], opcoes);
	}
	get temAcervo() {
		return this.acervo.length > 0;
	}
	/** Quantas vezes cada "k fios da bitola n" aparece no banco, por trifásico, principal e auxiliar (HTML:1689). */
	moda() {
		if (this._moda) return this._moda;
		const T = {
			t: {},
			m: {},
			a: {}
		};
		this.acervo.forEach((m) => (m.e || []).forEach((e) => {
			const f = e.f || [];
			if (f.length !== 1 || f[0].length > 2 && f[0][2]) return;
			const k = f[0][0];
			const n = f[0][1];
			const c = e.n === "trif" ? "t" : e.n === "auxi" ? "a" : e.n === "prin" ? "m" : "";
			if (!c || !(k >= 1 && k <= 8 && n >= 12 && n <= 40)) return;
			T[c][k + "x" + n] = (T[c][k + "x" + n] || 0) + 1;
		}));
		this._moda = T;
		return T;
	}
	/** A combinação de fio mais provável: perto do enchimento-alvo e comum nas fichas de fábrica (HTML:1696). */
	escolherFio(cls, ocupacaoDe, alvo, sg, teto) {
		const M = this.moda()[cls] || {};
		let best = null;
		for (let k = 1; k <= 6; k++) for (let i = 0; i < TABELA_AWG.length; i++) {
			const x = TABELA_AWG[i];
			if (x.awg < 17) continue;
			const w = {
				fios: k,
				awg: x.awg,
				diametro: x.diametro,
				area: k * x.area,
				alternativas: []
			};
			const o = ocupacaoDe(w);
			if (o == null || !(o > 0) || o > teto) continue;
			const e = Math.log(o / alvo);
			const sc = Math.log((M[k + "x" + x.awg] || 0) + FIO_B[k]) - e * e / (2 * sg * sg);
			if (!best || sc > best.sc) best = {
				w,
				sc
			};
		}
		return best ? best.w : null;
	}
	/** O fio comum mais próximo de uma seção de cobre (HTML:1703). */
	fioPerto(cls, A, sg, kmax) {
		const M = this.moda()[cls] || {};
		const s = sg || .07;
		let best = null;
		if (!(A > 0)) return null;
		for (let k = 1; k <= (kmax || 3); k++) for (let i = 0; i < TABELA_AWG.length; i++) {
			const x = TABELA_AWG[i];
			if (x.awg < 17) continue;
			const e = Math.log(k * x.area / A);
			if (Math.abs(e) > .3) continue;
			const sc = Math.log((M[k + "x" + x.awg] || 0) + FIO_B[k]) - e * e / (2 * s * s);
			if (!best || sc > best.sc) best = {
				sc,
				w: {
					fios: k,
					awg: x.awg,
					diametro: x.diametro,
					area: k * x.area,
					alternativas: []
				}
			};
		}
		return best ? best.w : null;
	}
	/** Enrolamento de fábrica de um motor do acervo, montado uma vez só (HTML:1725). */
	motor(m) {
		const cache = this._motor.get(m);
		if (cache !== void 0) return cache;
		let r = null;
		try {
			const F = fichaTextoParaEntrada(registroParaFichaTexto(m));
			const R = calcularFicha(F);
			if (R.ok && F.diametro > 0 && F.pacote > 0) {
				const ee = m.e || [];
				const P = ee.find((e) => e.n === "prin") || ee[0];
				const A = R.mono ? ee.find((e) => e.n === "auxi") || null : null;
				const es = P && P.es || [];
				const okF = (e) => !!(e && e.f && e.f.length && e.f.every((x) => x[0] >= 1 && x[0] <= 40 && (x[1] >= 6 && x[1] <= 40 || x[2] > 0)) && areaFiosAcervo(e) > 0);
				if (okF(P) && (!R.mono || okF(A))) {
					const Z = R.Z;
					const mT = new Array(Z).fill(0);
					const aT = new Array(Z).fill(0);
					R.bobinas.forEach((c) => {
						const t = R.mono && c.fase ? aT : mT;
						t[c.a % Z] += c.espiras;
						t[c.b % Z] += c.espiras;
					});
					const mista = !R.mono && (P.cm === "mista" || new Set(es).size > 1);
					const cond = R.mono ? maximo(mT) : mista ? maximo(es) : R.condRanhura;
					let iso = 0;
					if (R.mono) {
						const im = areaIsoladaAcervo(P);
						const ia = areaIsoladaAcervo(A);
						for (let s = 0; s < Z; s++) iso = Math.max(iso, mT[s] * im + aT[s] * ia);
					} else iso = cond * areaIsoladaAcervo(P);
					const u1 = P.f.length === 1 && !(P.f[0].length > 2 && P.f[0][2]) && P.f[0][1] >= 6 && P.f[0][1] <= 40;
					const f0 = P.f[0];
					r = {
						R,
						P,
						A,
						mista,
						cond,
						iso,
						cu: cond * areaFiosAcervo(P),
						uni: u1 ? {
							k: f0[0],
							n: f0[1]
						} : null,
						ncp: R.bobinas.filter((c) => c.fase === 0).length,
						aluminio: [P, A].some((e) => !!(e && e.f.some((x) => x[3]))),
						ambiguo: !R.mono && (mista || R.avisos.some((w) => /não batem|não fecha|ramos/.test(w.texto)))
					};
				}
			}
		} catch (e) {
			r = null;
		}
		this._motor.set(m, r);
		return r;
	}
	avisosDoRegistro(m) {
		let n = m.av ? m.av.length : 0;
		if (m.z && RANHURAS_USUAIS.indexOf(m.z) < 0) n += 1;
		return n;
	}
	/**
	* Motores do acervo com o mesmo núcleo do que foi medido: mesmas ranhuras e polos, diâmetro e
	* pacote quase iguais, fluxo parecido e enrolamento que cabe na ranhura medida (HTML:1746).
	*/
	buscar(I, x) {
		const L = this.acervo;
		if (this.opcoes.desligar || !L.length || !(I.D > 0 && I.L > 0)) return [];
		if (!this._indice) {
			const ix = {};
			L.forEach((m) => {
				if (m.z > 0 && m.p > 0 && m.di > 0 && m.l > 0 && (m.t === "m" || m.t === "t")) {
					const k = m.t + String(m.z) + "/" + m.p;
					(ix[k] = ix[k] || []).push(m);
				}
			});
			this._indice = ix;
		}
		const key = [
			x.mono,
			x.Z,
			x.p2,
			I.D,
			I.L,
			I.f
		].join("|");
		if (this._chave !== key) {
			this._chave = key;
			this._geo = (this._indice[(x.mono ? "m" : "t") + x.Z + "/" + x.p2] || []).filter((m) => Math.abs(m.di - I.D) <= Math.max(1.5, .015 * I.D) && Math.abs(m.l - I.L) <= Math.max(3, .04 * I.L) && (m.hz || 60) === I.f && !ehGerador(m) && !ehVentilador(m));
		}
		const gt = this.opcoes.toleranciaTri || .1;
		const gm = this.opcoes.toleranciaMono || .12;
		const out = [];
		this._geo.forEach((m) => {
			if (this.opcoes.excluir && this.opcoes.excluir(m)) return;
			const r = this.motor(m);
			if (!r || !(r.R.N > 0)) return;
			const er = Math.abs(Math.log(r.R.N * r.R.kw / r.R.Vf / (x.N * x.kw / x.Vf)));
			const ed = !x.mono && x.ncRaw > 0 && !r.mista && r.R.tipo === x.type && r.ncp === x.ncp ? Math.abs(Math.log(r.R.espirasBobina / x.ncRaw)) : 9;
			const dir = ed <= gt;
			if (!(Math.min(er, ed) <= (x.mono ? gm : gt))) return;
			const occ = x.u > 0 ? r.iso / x.u : null;
			if (occ != null && (occ < .5 || occ > .88)) return;
			if (I.PkW > 0 && m.cv > 0 && Math.abs(Math.log(m.cv * .7355 / I.PkW)) > .19) return;
			const firme = m.cf !== "b" && !this.avisosDoRegistro(m) && !r.ambiguo;
			out.push({
				m,
				r,
				occ,
				firme,
				dir,
				sc: Math.min(er, ed) + .5 * Math.abs(m.l - I.L) / I.L + .5 * Math.abs(m.di - I.D) / I.D + (firme ? 0 : .05) + (m.cf === "a" ? 0 : .02) + (dir ? -.03 : Math.abs(r.R.Vf / x.Vf - 1) < .02 && r.R.ramos === x.a ? 0 : .01) + (occ != null ? .4 * Math.abs(Math.log(occ / .74)) : 0) + (I.PkW > 0 && m.cv > 0 ? .3 * Math.abs(Math.log(m.cv * .7355 / I.PkW)) : 0)
			});
		});
		return out.map((c, i) => ({
			c,
			i
		})).sort((a, b) => a.c.sc - b.c.sc || a.i - b.i).map((o) => o.c);
	}
};
/**
* Auxiliar do monofásico: [espiras, seção] em proporção com o principal (HTML:1710).
* `ref` = motor de referência, se houver.
*/
function proporcaoAuxiliar(I, gerador, ref) {
	if (gerador) return [(I.tensaoExcitacao || 0) > 0 ? I.tensaoExcitacao / I.tensao : .5, .3];
	const t = ({
		cp: [I.bivolt ? 1.4 : 1.1, .7],
		fd: [.65, .28],
		psc: [1.3, .7],
		c2: [1.3, .7],
		rev: [1, 1]
	}[I.partida] || [1.1, .7]).slice();
	if (ref && ref.r.A) {
		const q = areaFiosAcervo(ref.r.A) / areaFiosAcervo(ref.r.P);
		if (q > .2 && q < 1.6) t[1] = q;
	}
	return t;
}
// painel-web/src/rebobinagem/nucleo.ts
/**
* Cálculo pelo núcleo: a partir das medidas do estator (ranhuras, polos, diâmetro, pacote,
* dente, coroa, ranhura) e da tensão, descobre espiras, fio e ligação.
* Porte de `calcCore` e `calcCore0` (HTML:847-1010), de `gerAux`/`auxEff` (HTML:835-845)
* e do ajuste de bancada `calFor` (HTML:1913).
*
* Diferenças deliberadas em relação ao protótipo:
* - função pura: a capa plástica do fio de poço (`ISO_PE`) é um parâmetro, não uma global;
* - o acervo entra por `Referencias` (injetado); sem ele o cálculo segue só pela física;
* - código morto do protótipo (`capped`, `fitWire`) não foi portado;
* - cada aviso tem um `codigo` estável, e o texto é o mesmo do protótipo.
*/
function excitacaoEfetiva(lay, Z, p, t) {
	const tmp = lay.bobinas.map((c) => ({ ...c }));
	let n = 0;
	lay.grupos.forEach((g) => {
		if (g.fase === 1) g.bobinas.forEach((ci, j) => {
			tmp[ci].peso = t[j];
			n += t[j];
		});
	});
	return fatorEnrolamento(tmp, 1, Z, p) * n;
}
/** Espiras inteiras da excitação o mais perto possível da tensão pedida (HTML:836-844). */
function ajustarExcitacao(lay, Z, p, t0, alvo) {
	const n = t0.length;
	if (n > 7) return t0;
	let best = t0;
	let be = Math.abs(excitacaoEfetiva(lay, Z, p, t0) - alvo);
	let bc = 0;
	const tot = Math.pow(3, n);
	for (let k = 1; k < tot; k++) {
		const t = [];
		let q = k;
		let c = 0;
		let ok = true;
		for (let j = 0; j < n; j++) {
			const d = q % 3 - 1;
			q = Math.floor(q / 3);
			const v = t0[j] + d;
			if (v < 1) {
				ok = false;
				break;
			}
			t.push(v);
			c += Math.abs(d);
		}
		if (!ok || !c) continue;
		const e = Math.abs(excitacaoEfetiva(lay, Z, p, t) - alvo);
		if (e < be - 1e-9 || Math.abs(e - be) < 1e-9 && c < bc) {
			best = t;
			be = e;
			bc = c;
		}
	}
	return best;
}
function falha(codigo, erro) {
	return {
		ok: false,
		codigo,
		erro
	};
}
const soma = (l) => l.reduce((x, y) => x + y, 0);
function calcularNucleo0(entrada, refs) {
	let I = entrada;
	if (I.maquina === "ger" && I.tipo === "mono") I = {
		...I,
		partida: "cp",
		modoAux: "livres",
		saida: 6
	};
	if (I.tipo === "tri" && I.pontas === 12) I = {
		...I,
		ramos: 2,
		ligacao: "D"
	};
	if (I.tipo === "tri" && I.pontas === 9) I = {
		...I,
		ramos: 2,
		ligacao: "Y"
	};
	if (I.tipo === "tri" && I.pontas === 90) I = {
		...I,
		ramos: 2,
		ligacao: "D",
		pontas: 9,
		p9d: true
	};
	if (I.tipo === "mono" && (I.partida === "rev" || I.saida === 2)) I = {
		...I,
		bivolt: false,
		...I.partida === "rev" ? { modoAux: "iguais" } : {}
	};
	const mono = I.tipo === "mono";
	const p2 = I.polos;
	const p = p2 / 2;
	const Z = I.ranhuras;
	const KFE = .95;
	const avisos = [];
	const av = (codigo, texto) => {
		avisos.push({
			codigo,
			texto
		});
	};
	const GER = I.maquina === "ger";
	const isoPE = I.maquina === "sub" && I.fioComCapa && I.espessuraCapa > 0 ? I.espessuraCapa : 0;
	const dIso = (d) => diametroIsolado(d, isoPE);
	const num = (x) => x > 0 ? x : 0;
	const Vexc = num(I.tensaoExcitacao);
	const frequencia = I.frequencia;
	if (!(Z > 0 && I.diametro > 0 && I.pacote > 0 && I.tensao > 0)) return falha("faltam_dados_basicos", "Preencha pelo menos a tensão, o número de ranhuras, o diâmetro interno e o comprimento do pacote.");
	if (!(p2 >= 2) || p2 % 2 !== 0 || Math.floor(p2) !== p2 || Math.floor(Z) !== Z || !(frequencia > 0)) return falha("faltam_dados_basicos", "Preencha pelo menos a tensão, o número de ranhuras, o diâmetro interno e o comprimento do pacote.");
	const D = I.diametro / 1e3;
	const L = I.pacote / 1e3;
	const tau = Math.PI * D / p2;
	const tsm = Math.PI * I.diametro / Z;
	let lay;
	let tipo = "mono";
	let a = mono ? num(I.ramosMono) > 0 ? I.ramosMono : I.bivolt ? 2 : 1 : I.ramos || 0;
	let yv = 0;
	if (mono) {
		const l = layoutMono(Z, p2, I.bobinasPrincipal || 0, I.modoAux || "", !!I.imbricado);
		if ("erro" in l) return l;
		lay = l;
		if (l.forcado) av("sem_ranhura_livre", "Com " + l.nm + " bobinas por polo no principal não sobra ranhura livre, então o auxiliar foi calculado dividindo ranhuras com ele.");
		if (p2 % a !== 0 || I.bivolt && a % 2) {
			av("ramos_mono_nao_dividem", "Com " + p2 + " polos" + (I.bivolt ? " e ligação bivolt" : "") + " não dá para dividir o principal em " + a + " ramos iguais. Usei " + (I.bivolt ? 2 : 1) + ".");
			a = I.bivolt ? 2 : 1;
		}
		if (Math.abs(l.graus - 90) > 12) av("aux_longe_90", "Com " + l.ts + " ranhuras por polo, passos iguais deixam o auxiliar a " + nf(l.graus) + "° do principal, longe dos 90°, e a partida perde força. Prefira a opção de passos diferentes.");
	} else {
		const irr = Z % 3 === 0 && Z / mdc(Z, p) % 3 !== 0 && Math.abs(Z / (2 * p) - Math.round(Z / (2 * p))) < 1e-9;
		if (Z % 3 !== 0 || Z / mdc(Z, p) % 3 !== 0 && !irr) return falha("tres_fases_impossivel", "Com " + Z + " ranhuras e " + p2 + " polos não dá para montar três fases iguais. Confira a contagem de ranhuras e o número de polos.");
		const q = Z / (6 * p);
		const qi = Math.abs(q - Math.round(q)) < 1e-9;
		const qr = Math.round(q);
		let t = I.camada || "auto";
		if (t === "auto") t = qi ? qr % 2 === 0 ? "polos" : "conc" : "dupla";
		if (t === "polos" && !(qi && qr % 2 === 0)) {
			av("camada_unica_polos", "Camada única por polos exige número par de ranhuras por polo e fase. Usei outro tipo.");
			t = qi ? "conc" : "dupla";
		}
		if (t === "conc" && !qi) {
			av("conc_fracionario", "Com ranhuras por polo e fase fracionárias só dá camada dupla.");
			t = "dupla";
		}
		const tsl = Z / p2;
		yv = num(I.passo) > 0 ? I.passo : Math.max(1, Math.round(tsl * 5 / 6));
		if (yv > Math.floor(tsl)) yv = Math.max(1, Math.floor(tsl));
		const l = layoutTri(Z, p, t, yv, irr);
		lay = l;
		tipo = l.tipo || t;
		if (irr) {
			const im = conferirIrregular(l, Z, p, p2);
			if ("erro" in im) return im.erro;
			av("irregular", im.aviso);
		}
		const cnt = [
			0,
			1,
			2
		].map((h) => l.bobinas.filter((c) => c.fase === h).length);
		if (cnt[0] !== cnt[1] || cnt[1] !== cnt[2]) return falha("fases_nao_fecham", "A distribuição das fases não fecha por igual com essa combinação de ranhuras e polos.");
		const gp = l.grupos.filter((g) => g.fase === 0).length;
		if (gp % a !== 0) {
			av("ramos_nao_dividem", "Com " + gp + " grupos por fase não dá para dividir em " + a + " ramos iguais. Calculei com 1 ramo.");
			a = 1;
		} else if (a > 1 && !ramosEquilibrados(l, a, Z, p)) {
			av("ramos_desequilibrados", "Com esse enrolamento, " + a + " ramos em paralelo ficariam com tensões diferentes e haveria corrente circulando entre eles. Calculei com 1 ramo" + (I.pontas > 6 ? " e 6 pontas" : "") + ".");
			a = 1;
		}
	}
	const Bdef = {
		2: .62,
		4: .72,
		6: .76,
		8: .78
	}[p2] || .75;
	let Bg;
	let src;
	const bt = num(I.larguraDente);
	const hy = num(I.alturaCoroa);
	if (num(I.inducaoManual) > 0) {
		Bg = I.inducaoManual;
		src = "manual";
	} else {
		let b = .88;
		let n = 0;
		if (bt > 0) {
			b = Math.min(b, 1.6 * bt * KFE / tsm);
			n++;
		}
		if (hy > 0) {
			b = Math.min(b, 1.45 * Math.PI * (hy / 1e3) * KFE / tau);
			n++;
		}
		if (n === 2) {
			Bg = Math.max(.35, b);
			src = "medido";
		} else if (n === 1) {
			Bg = Math.max(.35, Math.min(b, Bdef));
			src = "parcial";
		} else {
			Bg = Bdef;
			src = "tipico";
		}
	}
	const BgRaw = Bg;
	const src0 = src;
	let calN = 0;
	let calK = 1;
	const cal = I.ajuste;
	if (src !== "manual" && cal && cal[src] && cal[src].k > 0) {
		calK = Math.max(.8, Math.min(1.25, cal[src].k));
		calN = cal[src].n;
		Bg = Math.min(1, Bg / calK);
	}
	const phi = Bg * D * L / p;
	const Vf = mono ? I.tensao : I.ligacao === "Y" ? I.tensao / Math.sqrt(3) : I.tensao;
	const E = Vf * (GER ? 1 : mono ? .9 : .96);
	const kw = fatorEnrolamento(lay.bobinas, 0, Z, p);
	if (!(kw > .2)) return falha("kw_baixo", "Não consegui fechar o enrolamento com esses números. Confira ranhuras e polos.");
	const Ncalc = E / (4.44 * frequencia * kw * phi);
	const NcalcRaw = Ncalc * Bg / BgRaw;
	const usaRef = !GER && !isoPE && !(num(I.inducaoManual) > 0);
	const As = num(I.areaRanhura);
	const medidasRanhura = {
		sb: num(I.ranhuraFundo),
		st: num(I.ranhuraBoca),
		sh: num(I.ranhuraAltura),
		tiso: num(I.isolanteRanhura)
	};
	const uRef = usaRef && As > 0 ? (ranhuraUtil(medidasRanhura, As) || { util: 0 }).util || 0 : 0;
	let cmp = null;
	let force = null;
	const og = (I.espirasOriginais || []).filter((x) => x > 0);
	if (og.length) {
		const c = { espiras: og };
		cmp = c;
		if (mono) {
			const g0 = lay.grupos[0].bobinas;
			const bb = (n) => n + (n > 1 ? " bobinas" : " bobina");
			if (og.length !== g0.length) c.erro = "Você digitou as espiras de " + bb(og.length) + ", mas neste cálculo cada grupo do principal tem " + bb(g0.length) + ". Escolha " + bb(og.length) + " por grupo logo abaixo, ou digite as espiras de todas as bobinas do grupo, da maior para a menor.";
			else {
				const tmp = lay.bobinas.map((x) => ({ ...x }));
				lay.grupos.forEach((g) => {
					if (g.fase === 0) g.bobinas.forEach((ci, j) => tmp[ci].peso = og[j]);
				});
				c.kwOriginal = fatorEnrolamento(tmp, 0, Z, p);
				c.espirasSerie = soma(og) * p2 / a;
				c.razao = c.espirasSerie * c.kwOriginal / (NcalcRaw * kw);
			}
		} else {
			c.kwOriginal = kw;
			c.espirasSerie = og[0] * lay.bobinas.filter((x) => x.fase === 0).length / a;
			c.razao = c.espirasSerie / NcalcRaw;
		}
		if (!c.erro) {
			const r = c.razao;
			c.razaoAjustada = r * NcalcRaw / Ncalc;
			c.ok = r > .7 && r < 1.45;
			c.inducaoOriginal = BgRaw / r;
			c.inducaoDenteOriginal = bt > 0 ? c.inducaoOriginal * tsm / (bt * KFE) : null;
			if (I.usarOriginal && c.ok) force = c;
		}
	}
	let kwU = force ? force.kwOriginal : kw;
	let coils = lay.bobinas;
	let groups = lay.grupos;
	let condSlot;
	let Nreal;
	let mT = [];
	let aT = [];
	let referencia;
	let estimativa;
	let estimativaBruta;
	let nc = 0;
	let principal;
	let auxiliar;
	let kwa = 0;
	let rt = [0, 0];
	let espirasAux;
	let areaAux;
	let modoAux;
	let iguais;
	let imbricado;
	let espirasPorVoltAux;
	let excitacaoPendente;
	let espirasPorVolt;
	let excitacaoTri;
	let nmR;
	let naR;
	if (mono) {
		const dist = (tot, ph) => {
			const ws = lay.grupos.find((g) => g.fase === ph).bobinas.map((i) => lay.bobinas[i].peso);
			const s = soma(ws);
			return ws.map((w) => Math.max(1, Math.round(tot * w / s)));
		};
		let rfM = null;
		let snM = null;
		if (usaRef && !force) {
			const rf = refs.buscar({
				D: I.diametro,
				L: I.pacote,
				f: frequencia,
				PkW: num(I.potenciaKW)
			}, {
				mono: true,
				Z,
				p2,
				N: Ncalc,
				kw,
				Vf,
				a,
				u: uRef
			});
			if (rf.length) {
				referencia = { lista: rf };
				rfM = rf[0];
				const c = rf.find((c) => c.firme && (!(num(I.bobinasPrincipal) > 0) || I.bobinasPrincipal === c.r.R.principal.length) && a === c.r.R.ramos && Math.abs(Math.log(Vf / c.r.R.Vf)) < .16);
				if (c) {
					const F = c.r.R;
					const pr = F.principal;
					const ax = F.auxiliar;
					const t2 = pr.map((x) => x.espiras);
					const a2 = ax.map((x) => x.espiras);
					const l2 = layoutMonoSpans(Z, p2, pr.map((x) => x.passo), ax.map((x) => x.passo));
					if (!("erro" in l2)) {
						rfM = c;
						if (refs.opcoes.semCopiar) referencia.pode = c;
						else {
							l2.grupos.forEach((g) => g.bobinas.forEach((ci, j) => {
								const t = (g.fase ? a2 : t2)[j];
								l2.bobinas[ci].espiras = t;
								l2.bobinas[ci].peso = t;
							}));
							lay = l2;
							coils = l2.bobinas;
							groups = l2.grupos;
							kwU = fatorEnrolamento(l2.bobinas, 0, Z, p);
							snM = {
								t2,
								a2
							};
							referencia.snap = c;
							referencia.exato = true;
						}
					}
				}
			}
		}
		const tmE = dist(Ncalc * a / p2, 0);
		const tm = snM ? snM.t2 : force ? og.slice() : tmE;
		kwa = fatorEnrolamento(lay.bobinas, 1, Z, p);
		rt = proporcaoAuxiliar({
			partida: I.partida,
			bivolt: I.bivolt,
			tensaoExcitacao: Vexc,
			tensao: I.tensao
		}, GER, rfM);
		const Naux = rt[0] * (force ? force.espirasSerie * kwU : Ncalc * kw) / kwa;
		const ta = snM ? snM.a2 : GER ? ajustarExcitacao(lay, Z, p, dist(Naux / p2, 1), Naux * kwa) : dist(Naux / p2, 1);
		estimativa = tmE;
		estimativaBruta = dist(NcalcRaw * a / p2, 0);
		lay.grupos.forEach((g) => g.bobinas.forEach((ci, j) => {
			lay.bobinas[ci].espiras = (g.fase ? ta : tm)[j];
		}));
		Nreal = soma(tm) * p2 / a;
		const eq = new Array(Z).fill(0);
		lay.bobinas.forEach((c) => {
			const t = c.espiras * (c.fase ? rt[1] : 1);
			eq[c.a % Z] += t;
			eq[c.b % Z] += t;
		});
		condSlot = maximo(eq);
		mT = new Array(Z).fill(0);
		aT = new Array(Z).fill(0);
		lay.bobinas.forEach((c) => {
			const t = c.fase ? aT : mT;
			t[c.a % Z] += c.espiras;
			t[c.b % Z] += c.espiras;
		});
		principal = lay.grupos[0].bobinas.map((i) => lay.bobinas[i]);
		auxiliar = lay.grupos.find((g) => g.fase === 1).bobinas.map((i) => lay.bobinas[i]);
		if (GER) {
			espirasPorVoltAux = 1 / (4.44 * frequencia * kwa * phi);
			excitacaoPendente = !(Vexc > 0);
		}
		espirasAux = soma(ta) * p2;
		areaAux = rt[1];
		nmR = lay.nm;
		naR = lay.na;
		modoAux = snM ? "ficha" : lay.modo;
		iguais = snM ? false : lay.iguais;
		imbricado = snM ? !!lay.imbricadoPrincipal : !!I.imbricado;
	} else {
		const ncp = lay.bobinas.filter((c) => c.fase === 0).length;
		const ncE = Math.max(1, Math.round(Ncalc * a / ncp));
		nc = force ? og[0] : ncE;
		if (usaRef && !force) {
			const rf = refs.buscar({
				D: I.diametro,
				L: I.pacote,
				f: frequencia,
				PkW: num(I.potenciaKW)
			}, {
				mono: false,
				Z,
				p2,
				N: Ncalc,
				kw,
				Vf,
				a,
				u: uRef,
				type: tipo,
				ncp,
				ncRaw: Ncalc * a / ncp
			});
			if (rf.length) {
				referencia = {
					lista: rf,
					nc0: ncE
				};
				const ok = (c) => c.firme && c.r.R.tipo === tipo && c.r.ncp === ncp;
				const sn = rf.find((c) => ok(c) && c.dir) || rf.find((c) => ok(c) && Math.abs(Math.log(Vf / c.r.R.Vf)) < .06);
				if (sn) {
					const mesmaV = Math.abs(Math.log(Vf / sn.r.R.Vf)) < .06;
					const ncx = sn.dir ? sn.r.R.espirasBobina : sn.r.R.espirasBobina * (a / sn.r.R.ramos);
					const nr = Math.max(1, Math.round(ncx));
					if ((sn.dir || mesmaV) && ncx >= .6 && Math.abs(nr / ncx - 1) <= .035) {
						if (refs.opcoes.semCopiar) referencia.pode = sn;
						else {
							nc = nr;
							referencia.snap = sn;
							referencia.exato = sn.dir || a === sn.r.R.ramos;
						}
					}
				}
			}
		}
		estimativa = [ncE];
		estimativaBruta = [Math.max(1, Math.round(NcalcRaw * a / ncp))];
		lay.bobinas.forEach((c) => {
			c.espiras = nc;
		});
		Nreal = nc * ncp / a;
		condSlot = tipo === "dupla" ? 2 * nc : nc;
		if (GER) {
			const tpv = 1 / (4.44 * frequencia * kw * phi);
			espirasPorVolt = tpv;
			if (Vexc > 0) excitacaoTri = {
				espiras: Math.max(1, Math.round(Vexc / Math.sqrt(3) * tpv / ncp)),
				tensao: Vexc
			};
		}
		if (nc < 5) av("poucas_espiras", "Saíram só " + nc + " espiras por bobina: cada espira a mais ou a menos muda muito a tensão. Uma tensão de fase maior (estrela, ou menos ramos em paralelo) dá mais folga.");
	}
	const pontasR = !mono && (I.pontas === 12 || I.pontas === 9) && a === 2 ? I.pontas : !mono && I.pontas === 3 ? 3 : 6;
	const p9d = !!(I.p9d && pontasR === 9);
	const BgR = Bg * Ncalc * kw / (Nreal * kwU);
	const phiR = phi * Ncalc * kw / (Nreal * kwU);
	let tensaoExcitacaoReal;
	if (GER && mono) {
		tensaoExcitacaoReal = 4.44 * frequencia * phiR * excitacaoEfetiva(lay, Z, p, auxiliar.map((c) => c.espiras));
		if (Vexc > 0 && Math.abs(tensaoExcitacaoReal / Vexc - 1) > .1) av("excitacao_mono_distante", "A excitação de " + nf(Vexc) + " V pede tão poucas espiras neste ferro que, com espiras inteiras, ela fica em cerca de " + nf(tensaoExcitacaoReal) + " V. Para chegar mais perto, use menos bobinas na excitação: em “Grupos e bobinas por grupo”, escolha mais bobinas no principal. Ou confira a tensão informada.");
	}
	if (GER && excitacaoTri) {
		excitacaoTri.tensaoReal = Math.sqrt(3) * 4.44 * frequencia * phiR * kw * excitacaoTri.espiras * lay.bobinas.filter((c) => c.fase === 0).length;
		if (Math.abs(excitacaoTri.tensaoReal / excitacaoTri.tensao - 1) > .1) av("excitacao_tri_distante", "A excitação de " + nf(excitacaoTri.tensao) + " V pede tão poucas espiras neste ferro que, com espiras inteiras, ela fica em cerca de " + nf(excitacaoTri.tensaoReal) + " V. Confira a tensão informada ou use o enrolamento de excitação do original.");
	}
	const Bt = bt > 0 ? BgR * tsm / (bt * KFE) : null;
	const By = hy > 0 ? phiR / (2 * (hy / 1e3) * L * KFE) : null;
	const k3 = mono ? 1 : Math.sqrt(3);
	const lig = mono ? null : I.ligacao;
	const paraLinha = (x) => mono ? x : lig === "D" ? x * Math.sqrt(3) : x;
	const paraFase = (x) => mono ? x : lig === "D" ? x / Math.sqrt(3) : x;
	const estimarKW = (i) => {
		let e = {
			eta: .75,
			pf: .75
		};
		let k = 0;
		for (let j = 0; j < 3; j++) {
			k = k3 * I.tensao * i * e.eta * e.pf / 1e3;
			e = rendimentoFp(k, mono);
		}
		return k;
	};
	let IL = null;
	let kW = null;
	let basis = null;
	const Su = ranhuraUtil(medidasRanhura, As);
	const occT = limiteOcupacao(num(I.ocupacao) > 0 ? I.ocupacao : .7);
	if (Su && excitacaoTri) Su.util *= .85;
	const sn = referencia && referencia.snap;
	const auxFab = mono && sn && sn.r.A ? fioDoAcervo(sn.r.A) || fioParaSecao(areaFiosAcervo(sn.r.A), fiosEmMaoAcervo(sn.r.A), null, 0) : null;
	const sq = (w) => w.areaIsolada || w.fios * dIso(w.diametro) * dIso(w.diametro);
	const auxOf = (w) => auxFab || refs.fioPerto("a", w.area * areaAux) || escolherFio(w.area * areaAux);
	const occ1 = (w) => {
		if (!Su || !w) return null;
		if (!mono) return condSlot * sq(w) / Su.util;
		const wa = auxOf(w);
		let mx = 0;
		for (let s = 0; s < Z; s++) mx = Math.max(mx, (mT[s] * sq(w) + aT[s] * sq(wa)) / Su.util);
		return mx;
	};
	const cls = mono ? "m" : "t";
	const dens = num(I.densidade) > 0 ? I.densidade : 5.5;
	const Jn = dens === 5.5 ? mono ? 8 : 6 : dens;
	let rec = null;
	let recPor = "";
	if (Su) {
		const rm = mono && referencia ? referencia.lista[0] : null;
		if (sn) {
			const At = mono ? areaFiosAcervo(sn.r.P) : sn.r.cu / condSlot;
			const x = fioDoAcervo(sn.r.P);
			if (x && Math.abs(Math.log(x.area / At)) < .03) {
				rec = x;
				recPor = "fab";
			} else {
				rec = fioParaSecao(At, fiosEmMaoAcervo(sn.r.P), null, 0);
				if (rec) {
					rec.alternativas = [];
					recPor = "fabEq";
				}
			}
			if (rec && occ1(rec) > .88) {
				rec = null;
				recPor = "";
			}
		} else if (rm) {
			rec = refs.escolherFio(cls, occ1, Math.min(.78, Math.max(.6, rm.r.iso / Su.util)), .045, .79);
			if (rec) recPor = "nucleo";
		}
		if (!rec) {
			const fp = refs.opcoes.parametrosFio || [
				.74,
				.07,
				.78
			];
			rec = refs.escolherFio(cls, occ1, fp[0], fp[1], fp[2]) || refs.escolherFio(cls, occ1, .74, .07, .8);
			if (rec) recPor = "ranhura";
		}
	}
	const fit = rec;
	const Ipl = num(I.corrente);
	const kva = num(I.potenciaKVA);
	const PkW = num(I.potenciaKW);
	if (Ipl > 0) {
		IL = Ipl;
		basis = "placa";
		kW = PkW > 0 ? PkW : estimarKW(IL);
	} else if (kva > 0) {
		IL = kva * 1e3 / (k3 * I.tensao);
		kW = kva * (mono ? 1 : .8);
		basis = "potencia";
	} else if (PkW > 0) {
		kW = PkW;
		const e = GER ? {
			eta: 1,
			pf: mono ? 1 : .8
		} : rendimentoFp(kW, mono);
		IL = kW * 1e3 / (k3 * I.tensao * e.eta * e.pf);
		basis = "potencia";
	} else if (Su) {
		if (rec) basis = "ranhura";
		else av("fio_nao_cabe_ranhura", "Nem o fio mais fino cabe: são " + nf(condSlot) + " condutores por ranhura para " + nf(Su.util) + " mm² de espaço útil. Confira as medidas da ranhura.");
	}
	let wire = null;
	let need;
	if (rec) {
		wire = rec;
		if (basis !== "ranhura" && IL != null) need = paraFase(IL) / a / Jn;
	} else if (basis && basis !== "ranhura") {
		need = paraFase(IL) / a / Jn;
		wire = escolherFio(need);
	}
	const fioAuto = wire;
	let wsel = false;
	const awgManual = num(I.awgManual);
	if (wire && awgManual >= 6 && awgManual <= 40 && (wire.misto || awgManual !== wire.awg || num(I.fiosManual) > 0 && I.fiosManual !== wire.fios)) {
		const w = fioAwg(awgManual);
		const k = num(I.fiosManual) > 0 ? I.fiosManual : wire.fios;
		wire = {
			fios: k,
			awg: w.awg,
			diametro: w.diametro,
			area: k * w.area,
			alternativas: []
		};
		wsel = true;
	}
	if (basis === "ranhura") {
		IL = paraLinha(Jn * wire.area * a);
		kW = estimarKW(IL);
	}
	let If;
	let Ip;
	let J;
	let ocupacao;
	let enchimento;
	let fioAux;
	if (IL != null) {
		const w = wire;
		Ip = paraFase(IL) / a;
		If = paraFase(IL);
		J = Ip / w.area;
		if (Su) {
			ocupacao = occ1(w);
			enchimento = condSlot * w.area / As;
			const occ = ocupacao;
			const oc = nf(occ * 100) + " %";
			if (occ > .8) av("ocupacao_nao_cabe", wsel ? "O " + textoFio(w) + " que você escolheu ocuparia " + oc + " da ranhura: não cabe. Escolha um fio mais fino." : recPor === "fab" ? "O " + textoFio(w) + " é o fio de fábrica deste núcleo, mas na ranhura que você mediu ele ocuparia " + oc + ". Confira as medidas da ranhura." : "O fio calculado ocuparia " + oc + " da ranhura: não cabe. Confira as medidas da ranhura.");
			else if (occ > .78) av("ranhura_apertada", "Ranhura apertada: " + oc + " ocupada. Dá para colocar, mas exige capricho e isolante fino.");
			else if (occ < .55 && !wsel && w.fios === 6 && w.awg === 17) av("ranhura_folgada", "Mesmo com 6 fios AWG 17 em mão a ranhura fica só " + oc + " ocupada. Para aproveitar o núcleo, use mais ramos em paralelo, ou confira as medidas da ranhura.");
			if (basis !== "ranhura" && J > (mono ? 16 : 10)) av("densidade_muito_alta", wsel ? "Com o " + textoFio(w) + " a densidade de corrente vai a " + nf(J, 1) + " A/mm², acima do usual: o motor trabalha quente na potência informada." : "Pela potência informada, o fio que cabe nesta ranhura trabalharia a " + nf(J, 1) + " A/mm², acima do usual. O núcleo parece pequeno para essa potência, ou a ranhura foi medida menor do que é. Apague a potência para ver quanto este núcleo entrega.");
			else if (basis !== "ranhura" && !wsel && J < (mono ? 3.5 : 2.5)) av("densidade_muito_baixa", "Pela potência informada sobra cobre: o fio que enche a ranhura trabalharia a só " + nf(J, 1) + " A/mm². O núcleo parece ser de um motor mais forte, ou a ranhura foi medida maior do que é.");
		}
		if (isoPE > 0 && w.diametro < .4) av("capa_fio_fino", "Com capa de " + nf(isoPE, 2) + " mm de cada lado, o fio que cabe nesta ranhura ficou fino demais (" + nf(w.diametro, 2) + " mm de cobre). Confira a espessura da capa e as medidas da ranhura. Se este motor usava fio esmaltado (motor a óleo ou encapsulado), desmarque a opção de capa plástica.");
		if (w.muitoGrosso) av("fio_muito_grosso", "A seção de cobre pedida passa de 6 fios AWG 6 em mão. Divida o enrolamento em ramos em paralelo ou confira a potência informada.");
		if (w.muitoFino) av("fio_muito_fino", "O fio saiu mais fino que AWG 40: frágil demais para enrolar à mão. Uma tensão de fase menor (triângulo, ou ramos em paralelo) engrossa o fio.");
		if (mono) fioAux = auxOf(w);
	}
	if (Bt != null && Bt > 1.8) av("dente_saturado", "Dente saturado (" + nf(Bt, 2) + " T). A corrente a vazio vai subir muito: reduza a indução ou confira a largura do dente.");
	if (By != null && By > 1.65) av("coroa_saturada", "Coroa saturada (" + nf(By, 2) + " T). Reduza a indução ou confira a altura da coroa.");
	const R = {
		ok: true,
		origem: "nucleo",
		mono,
		tipo,
		ramos: a,
		Z,
		polos: p2,
		avisos,
		fonteInducao: force ? "original" : src,
		fonteInducaoBruta: src0,
		inducaoBruta: BgRaw,
		ajusteN: calN,
		ajusteK: calK,
		comparacao: cmp,
		forcado: !!force,
		queriaOriginal: !!I.usarOriginal,
		kw: kwU,
		bobinas: coils,
		grupos: groups,
		passoY: yv,
		Vf,
		tensao: I.tensao,
		ligacao: lig,
		frequencia,
		bivolt: mono && !!I.bivolt,
		partida: I.partida,
		pontas: pontasR,
		p9d,
		rede: I.rede,
		saida: I.saida,
		N: Nreal,
		condRanhura: condSlot,
		Bg: BgR,
		fluxo: phiR,
		Bt,
		By,
		areaRanhura: As,
		ranhuraUtil: Su,
		ocupacao: ocupacao == null ? null : ocupacao,
		enchimento: enchimento == null ? null : enchimento,
		fio: IL != null ? wire : null,
		fioAux: fioAux == null ? void 0 : fioAux,
		espirasBobina: nc,
		estimativa,
		estimativaBruta,
		ocupacaoAlvo: occT,
		fioAuto,
		origemFio: recPor,
		fioManual: wsel,
		fioRecomendado: fit,
		capaPE: isoPE,
		maquina: I.maquina,
		capacitor: I.capacitor || "",
		base: basis
	};
	if (IL != null) {
		R.IL = IL;
		R.If = If;
		R.Ip = Ip;
		R.kW = kW;
		R.J = J;
	}
	if (need !== void 0) R.secaoNecessaria = need;
	if (referencia) R.referencia = referencia;
	if (mono) {
		R.principal = principal;
		R.auxiliar = auxiliar;
		R.nm = nmR;
		R.na = naR;
		R.modoAux = modoAux;
		R.iguais = iguais;
		R.imbricado = imbricado;
		R.ts = lay.ts;
		R.deslocamento = lay.deslocamento;
		R.graus = lay.graus;
		R.kwAux = kwa;
		R.espirasAux = espirasAux;
		R.areaAux = areaAux;
		if (GER) {
			R.espirasPorVoltAux = espirasPorVoltAux;
			R.excitacaoPendente = excitacaoPendente;
			R.tensaoExcitacaoReal = tensaoExcitacaoReal;
		}
	} else if (GER) {
		R.espirasPorVolt = espirasPorVolt;
		if (excitacaoTri) R.excitacaoTri = excitacaoTri;
	}
	if (Vexc > 0 || GER) R.tensaoExcitacao = Vexc;
	return R;
}
/** Ramos em paralelo testados quando o trifásico não fixa o número (HTML:850). */
const RAMOS_TESTADOS = [
	1,
	2,
	3,
	4,
	5,
	6,
	8,
	10,
	12
];
/**
* Calcula o enrolamento pelo núcleo. No trifásico com `ramos` = 0 (e ligações de 6 pontas ou 3 pontas)
* escolhe o menor número de ramos em paralelo que deixa o fio em até 4 fios AWG 17 em mão.
* Nunca lança exceção por dado ruim.
*/
function calcularNucleo(I, opcoes = {}) {
	const refs = opcoes.referencias || Referencias.vazias();
	if (I.tipo !== "tri" || I.ramos > 0 || I.pontas === 12 || I.pontas === 9 || I.pontas === 90) return calcularNucleo0(I, refs);
	const J = I.awgManual ? {
		...I,
		awgManual: 0,
		fiosManual: 0
	} : I;
	const ok = [];
	const maxFios = refs.opcoes.maxFios || 4;
	for (let i = 0; i < RAMOS_TESTADOS.length; i++) {
		const a = RAMOS_TESTADOS[i];
		const R = calcularNucleo0({
			...J,
			ramos: a
		}, refs);
		if (!R.ok) {
			if (a === 1) return R;
			continue;
		}
		if (R.ramos !== a) continue;
		const w = R.fioAuto;
		ok.push({
			R,
			good: !w || w.fios <= maxFios && w.awg >= 17 && !w.muitoGrosso && !w.muitoFino,
			k: w ? w.fios + (w.muitoGrosso ? 9 : 0) : 0
		});
	}
	let pick = ok.find((o) => o.good && o.R.espirasBobina >= 6) || ok.find((o) => o.good);
	if (!pick) {
		let melhor = ok[0];
		ok.forEach((o) => {
			if (o.k < melhor.k) melhor = o;
		});
		pick = melhor;
	}
	if (ok[0].R.ranhuraUtil) {
		const f = ok.filter((o) => o.R.ocupacao != null);
		const l = [
			f.filter((o) => o.good && o.R.espirasBobina >= 6),
			f.filter((o) => o.good),
			f
		].find((x) => x.length);
		const l0 = l && l.find((o) => o.R.ocupacao >= .66);
		if (l) {
			let esc = l0 || l[0];
			if (!l0) l.forEach((o) => {
				if (o.R.ocupacao > esc.R.ocupacao + .03) esc = o;
			});
			pick = esc;
		}
	}
	const ex = ok.find((o) => o.R.referencia && o.R.referencia.exato);
	if (ex) pick = ex;
	const escolhido = pick;
	const R = I.awgManual ? calcularNucleo0({
		...I,
		ramos: escolhido.R.ramos
	}, refs) : escolhido.R;
	if (R.ok) R.ramosAutomaticos = true;
	return R;
}
// painel-web/src/rebobinagem/legado.ts
/**
* Leitores dos dados já existentes: o motor salvo no app (texto livre) e o registro do acervo.
* Ambos devolvem a mesma coisa: a `ficha` numérica para `calcularFicha` (ou `null` se faltar
* dado), a lista do que `faltando` impede o desenho e as `suposicoes` feitas na leitura.
*
* - `lerRegistroAcervo` é fiel ao protótipo (`bancoFicha` + `fichaF`): a `ficha` é a mesma, bit a bit.
* - `lerMotorSalvo` interpreta os textos do cadastro antigo (docs/DADOS-DOS-MOTORES.md). Onde o
*   texto é ambíguo ele escolhe uma leitura, registra a suposição e segue; nunca lança exceção.
*/
/** Confere a ficha numérica do mesmo jeito que `calcularFicha`, sem calcular. */
function conferirFaltas(F) {
	const f = [];
	const falta = (campo, codigo, texto) => {
		f.push({
			campo,
			codigo,
			texto
		});
	};
	if (!(F.ranhuras > 0)) falta("canal", "faltam_dados_basicos", "Informe o número de ranhuras (canal).");
	if (!(F.polos >= 2) || F.polos % 2 !== 0 || Math.floor(F.polos) !== F.polos) falta("rotacao", "faltam_dados_basicos", "Informe a rotação (para saber os polos).");
	if (!(F.tensao > 0)) falta("voltagem", "faltam_dados_basicos", "Informe a voltagem.");
	const bobinas = (ps, es, campoPasse, campoEsp, nome) => {
		if (!ps.length) falta(campoPasse, "faltam_passos", "Informe os passos do " + nome + ", por exemplo 4-6-8.");
		else if (!es.length) falta(campoEsp, "faltam_espiras", "Informe as espiras de cada bobina do " + nome + ".");
		else if (es.some((x) => !(x > 0)) || es.length !== 1 && es.length !== ps.length) falta(campoEsp, "bobinas_incompletas", "Preencha o passo e as espiras de todas as bobinas do " + nome + ".");
	};
	const bitola = (n) => n >= 6 && n <= 40;
	if (F.tipo === "mono") {
		bobinas(F.passosPrincipal, F.espirasPrincipal, "passe", "espiras", "principal");
		bobinas(F.passosAux, F.espirasAux, "auxiliar.passe", "auxiliar.espiras", "auxiliar");
		if (!bitola(F.awgPrincipal)) falta("bitolaFio", "falta_bitola", "Informe a bitola do fio (AWG de 6 a 40).");
	} else {
		if (!(F.espirasTri > 0)) falta("espiras", "faltam_espiras_bobina", "Informe as espiras por bobina.");
		if (!bitola(F.awgTri)) falta("bitolaFio", "falta_bitola", "Informe a bitola do fio (AWG de 6 a 40).");
	}
	return f;
}
/** Lê um registro do acervo. A `ficha` é exatamente a do protótipo (`fichaF(bancoFicha(m))`). */
function lerRegistroAcervo(r) {
	const txt = registroParaFichaTexto(r);
	const F = fichaTextoParaEntrada(txt);
	const sup = [];
	if (!(r.p && r.p > 0)) sup.push({
		campo: "polos",
		codigo: "polos_padrao",
		texto: "Polos não informados: usei 4."
	});
	if (!listaTensoes(r.v).length) sup.push({
		campo: "voltagem",
		codigo: "tensao_padrao",
		texto: "Voltagem não informada: usei " + (r.t === "m" ? "127" : "220") + " V."
	});
	if (!r.hz) sup.push({
		campo: "frequencia",
		codigo: "frequencia_padrao",
		texto: "Frequência não informada: usei 60 Hz."
	});
	if (!(r.z && r.z > 0) && txt.xZ && +txt.xZ > 0) sup.push({
		campo: "canal",
		codigo: "ranhuras_estimadas",
		texto: "Ranhuras estimadas pelos polos e passos: " + txt.xZ + "."
	});
	const faltando = conferirFaltas(F);
	return {
		ficha: faltando.length ? null : F,
		fichaTexto: txt,
		faltando,
		suposicoes: sup,
		resumo: {
			tipo: F.tipo,
			polos: F.polos,
			ranhuras: F.ranhuras,
			potenciaCv: r.cv || 0,
			gerador: /gerador|alternador/i.test(r.a || "")
		}
	};
}
const KW_POR_HP = .7457;
function numeroPt(t) {
	const v = parseFloat(String(t == null ? "" : t).replace(",", "."));
	return isFinite(v) ? v : 0;
}
/** Números de um texto, aceitando vírgula decimal ("25,2-26,0" → [25.2, 26]). */
function numeros(t) {
	const m = String(t == null ? "" : t).match(/\d+(?:[.,]\d+)?/g);
	return m ? m.map((x) => parseFloat(x.replace(",", "."))) : [];
}
/** "1/3 cv", "3/4", "5,0 cv", "15,0 kva", "7.5 hp" → { cv, gerador, unidade }. */
function lerPotencia(t) {
	const s = String(t == null ? "" : t).toLowerCase().trim();
	if (!s) return null;
	let v = 0;
	const fr = s.match(/(\d+)\s*\/\s*(\d+)/);
	if (fr && +fr[2] > 0) v = +fr[1] / +fr[2];
	else {
		const n = numeros(s);
		v = n.length ? n[0] : 0;
	}
	if (!(v > 0)) return null;
	const un = /kva/.test(s) ? "kva" : /kw/.test(s) ? "kw" : /hp/.test(s) ? "hp" : /cv/.test(s) ? "cv" : "";
	const kw = un === "kva" ? v * .8 : un === "kw" ? v : un === "hp" ? v * KW_POR_HP : v * .7355;
	return {
		cv: kw / .7355,
		kw,
		unidade: un || "cv"
	};
}
/** "2x17AWG", "3×19 + 3×21 AWG", "26-27", "17" → pares fios × AWG (bitolas soltas viram 1 fio). */
function lerFios(t) {
	const s = String(t == null ? "" : t).toLowerCase();
	const pares = [];
	const re = /(\d+)\s*[x×*]\s*(\d+)/g;
	let m;
	while (m = re.exec(s)) pares.push({
		fios: +m[1],
		awg: +m[2]
	});
	if (pares.length) return {
		pares,
		alternativas: false
	};
	const soltos = (s.match(/\d+/g) || []).map(Number).filter((n) => n >= 6 && n <= 40);
	if (soltos.length) return {
		pares: [{
			fios: 1,
			awg: soltos[0]
		}],
		alternativas: soltos.length > 1
	};
	return {
		pares: [],
		alternativas: false
	};
}
/** Combina bitolas misturadas em um fio equivalente (mesma seção, bitola dominante). */
function fioEquivalente(p) {
	if (p.length === 1) return {
		awg: p[0].awg,
		fios: p[0].fios,
		misto: false
	};
	const dom = p.slice().sort((a, b) => b.fios - a.fios || a.awg - b.awg)[0];
	const total = p.reduce((s, x) => s + x.fios * areaAwg(x.awg), 0);
	return {
		awg: dom.awg,
		fios: Math.max(1, Math.round(total / areaAwg(dom.awg))),
		misto: true
	};
}
/**
* Entre ler os números do passe como distância em ranhuras ("passo") ou como "1:x" (passo = x - 1),
* fica a leitura que fecha com o passo polar: concêntrico termina em `ts - 1` (ou menos, de 2 em 2).
*/
function escolherLeituraPasse(nums, ts) {
	const max = Math.max.apply(null, nums);
	const cabe = (m) => ts > 0 && m <= ts - 1 + 1e-9 && m >= 1 && (ts - 1 - m) % 2 === 0;
	if (cabe(max)) return {
		passos: nums.slice(),
		comoIntervalo: false,
		certo: true
	};
	if (cabe(max - 1)) return {
		passos: nums.map((x) => x - 1),
		comoIntervalo: true,
		certo: true
	};
	return {
		passos: nums.slice(),
		comoIntervalo: false,
		certo: false
	};
}
const dec = (a, b) => b - a;
function listaPasse(t) {
	const s = String(t == null ? "" : t);
	return {
		nums: (s.match(/\d+/g) || []).map(Number).filter((x) => x >= 1),
		dupla: /\d\s*d\b/i.test(s) || /dupla/i.test(s)
	};
}
/** Lê um motor salvo no app. Nunca lança exceção; veja `LeituraMotor`. */
function lerMotorSalvo(m) {
	const sup = [];
	const supor = (campo, codigo, texto) => {
		sup.push({
			campo,
			codigo,
			texto
		});
	};
	const novo = m.bobinagem && typeof m.bobinagem === "object" ? m.bobinagem : null;
	const auxiliar = m.auxiliar || null;
	let f = numeroPt(m.frequencia);
	if (!(f > 0)) {
		f = 60;
		supor("frequencia", "frequencia_padrao", "Frequência não informada: usei 60 Hz.");
	}
	const rpm = numeros(m.rotacao)[0] || 0;
	let polos = 0;
	if (rpm > 0) {
		polos = Math.max(2, 2 * Math.floor(60 * f / rpm));
		supor("rotacao", "polos_da_rotacao", "Polos deduzidos da rotação (" + rpm + " rpm a " + f + " Hz): " + polos + ".");
	}
	const faseTxt = String(m.fase == null ? "" : m.fase).trim();
	const auxPasse = listaPasse(auxiliar && auxiliar.passe).nums;
	let tipo;
	if (/^1|mono/i.test(faseTxt)) tipo = "mono";
	else if (/^3|tri/i.test(faseTxt)) tipo = "tri";
	else {
		tipo = auxPasse.length || auxiliar && String(auxiliar.espiras || "").trim() ? "mono" : "tri";
		supor("fase", "fase_deduzida", "Fase não informada: considerei " + (tipo === "mono" ? "monofásico (tem auxiliar)" : "trifásico") + ".");
	}
	const pot = lerPotencia(m.potencia);
	if (pot && pot.unidade === "kva") supor("potencia", "kva_para_kw", "Potência em kVA: converti para kW com fator de potência 0,8 (gerador).");
	else if (pot && !/cv|hp|kw|kva/i.test(String(m.potencia))) supor("potencia", "potencia_em_cv", "Potência sem unidade: considerei cv.");
	const grupos = String(m.voltagem == null ? "" : m.voltagem).split("/").map((g) => numeros(g)[0]).filter((x) => x > 0);
	let tensao = grupos.length ? grupos[0] : 0;
	let bivolt = false;
	if (grupos.length > 1) {
		if (tipo === "mono" && Math.abs(Math.max.apply(null, grupos) / Math.min.apply(null, grupos) - 2) < .3) {
			bivolt = true;
			tensao = Math.min.apply(null, grupos);
			supor("voltagem", "bivolt", "Motor bivolt (" + grupos.join("/") + " V): calculei na menor tensão, com dois ramos.");
		} else supor("voltagem", "tensao_primeira", "Voltagem com várias tensões (" + grupos.join("/") + " V): usei a primeira, " + tensao + " V.");
	}
	const corrente = numeros(m.amperagem)[0] || 0;
	let D = numeros(m.diametro)[0] || 0;
	let L = numeros(m.pacote)[0] || 0;
	if (D > 1e3) {
		supor("diametro", "diametro_absurdo", "Diâmetro " + D + " mm parece erro de digitação: ignorei.");
		D = 0;
	}
	if (L > 2e3) {
		supor("pacote", "pacote_absurdo", "Pacote " + L + " mm parece erro de digitação: ignorei.");
		L = 0;
	}
	let Z = Math.round(numeros(m.canal)[0] || 0);
	if (!(Z > 0)) {
		const c = String(m.area == null ? "" : m.area).match(/canal\w*\s*(\d+)/i);
		if (c) {
			Z = +c[1];
			supor("canal", "ranhuras_do_texto", "Ranhuras tiradas do campo área: " + Z + ".");
		}
	}
	const pp = listaPasse(m.passe);
	const esp = numeros(m.espiras).map(Math.round);
	const fio = lerFios(m.bitolaFio);
	if (fio.alternativas) supor("bitolaFio", "bitola_alternativa", "Bitola com mais de um valor: usei o primeiro.");
	const eq = fio.pares.length ? fioEquivalente(fio.pares) : null;
	if (eq && eq.misto) supor("bitolaFio", "bitola_mista", "Bitolas misturadas: usei " + eq.fios + " × AWG " + eq.awg + ", de mesma seção de cobre.");
	if (!(Z > 0) && tipo === "mono" && polos > 0 && pp.nums.length) {
		Z = polos * Math.max.apply(null, pp.nums);
		supor("canal", "ranhuras_estimadas", "Ranhuras estimadas pelos polos e passos: " + Z + ".");
	}
	const ts = Z > 0 && polos > 0 ? Z / polos : 0;
	const txt = {
		xtipo: tipo,
		xBivolt: bivolt,
		xNome: "",
		xObs: String(m.observacoes || ""),
		xZ: Z > 0 ? String(Z) : "",
		xPolos: polos > 0 ? String(polos) : "",
		xV: tensao > 0 ? String(tensao) : "",
		xf: String(f),
		xP: pot ? String(pot.cv) : "",
		xI: corrente > 0 ? String(corrente) : "",
		xD: D > 0 ? String(D) : "",
		xL: L > 0 ? String(L) : "",
		.../alum/i.test(String(m.bitolaFio ?? "")) ? { xAl: "1" } : {}
	};
	const passosTxt = (spans) => spans.map((s) => "1:" + (s + 1)).join(", ");
	if (tipo === "mono") {
		if (pp.nums.length) {
			const l = escolherLeituraPasse(pp.nums, ts);
			txt.xMp = passosTxt(l.passos);
			supor("passe", "passe_como_" + (l.comoIntervalo ? "um_dois_pontos" : "distancia"), l.comoIntervalo ? "Passe lido como \"1:x\" (passo = x − 1)." : "Passe lido como distância em ranhuras entre os lados da bobina.");
		}
		txt.xMe = (esp.length ? esp : []).join(", ");
		if (eq) {
			txt.xMawg = String(eq.awg);
			txt.xMk = String(eq.fios);
		}
		const ap = listaPasse(auxiliar && auxiliar.passe).nums;
		if (ap.length) txt.xAp = passosTxt(escolherLeituraPasse(ap, ts).passos);
		txt.xAe = numeros(auxiliar && auxiliar.espiras).map(Math.round).join(", ");
		const fa = lerFios(auxiliar && auxiliar.fio);
		if (fa.pares.length) {
			const e2 = fioEquivalente(fa.pares);
			txt.xAawg = String(e2.awg);
			txt.xAk = String(e2.fios);
		}
		const cap = String(auxiliar && auxiliar.capacitor || "").trim();
		txt.xCap = cap;
		if (/^sem/i.test(cap)) {
			txt.xPartida = "fd";
			supor("partida", "partida_suposta_fd", "Tipo de partida não informado: a ficha diz que não tem capacitor, então considerei fase dividida com chave centrífuga.");
		} else if (lerCapacitor(cap, 0)?.dois) {
			txt.xPartida = "c2";
			supor("partida", "partida_suposta_c2", "Tipo de partida não informado: a ficha traz dois capacitores bem diferentes, então considerei capacitor de partida e permanente, com chave centrífuga.");
		} else {
			txt.xPartida = "cp";
			supor("partida", "partida_suposta", "Tipo de partida não informado: considerei capacitor de partida com chave centrífuga.");
		}
	} else {
		let spans = [];
		if (pp.nums.length) {
			const l = escolherLeituraPasse(pp.nums.slice().sort(dec), ts);
			spans = l.passos;
			if (!l.certo) {
				const tentativas = [pp.nums, pp.nums.map((x) => x - 1)];
				const p = polos / 2;
				for (let i = 0; i < tentativas.length; i++) {
					const y = tentativas[i].slice().sort(dec)[0];
					if (y >= 1 && Z > 0 && Z % 3 === 0 && p >= 1) {
						const lay = layoutTri(Z, p, "dupla", Math.min(y, Math.floor(ts)), false);
						if (lay && lay.bobinas.length) {
							spans = tentativas[i];
							break;
						}
					}
				}
			}
			txt.xTp = passosTxt(spans.slice().sort(dec).filter((x, i, a) => a.indexOf(x) === i));
			supor("passe", "passe_tri", "Passe do trifásico lido como passo(s) de bobina: " + spans.join("-") + ".");
		}
		if (pp.dupla) txt.xTcam = "dupla";
		if (pp.dupla) supor("passe", "camada_dupla", "O \"d\" no passe indica camada dupla.");
		if (esp.length) {
			const mt = esp.reduce((s, x) => s + x, 0) / esp.length;
			const igual = esp.every((x) => x === esp[0]);
			txt.xTe = String(igual ? esp[0] : Math.round(mt));
			if (!igual) supor("espiras", "espiras_diferentes", "Espiras diferentes por bobina: usei a média, " + Math.round(mt) + ".");
		}
		if (eq) {
			txt.xTawg = String(eq.awg);
			txt.xTk = String(eq.fios);
		}
		const lg = String(m.ligacao == null ? "" : m.ligacao).toLowerCase();
		txt.xTa = /paral/.test(lg) ? "2" : "1";
		if (/paral/.test(lg)) supor("ligacao", "ramos_paralelo", "Ligação em paralelo: calculei com 2 ramos.");
		txt.xLig = "D";
		txt.xPontas = "6";
	}
	let F = fichaTextoParaEntrada(txt);
	if (novo) F = {
		...F,
		...novo
	};
	const faltando = conferirFaltas(F);
	return {
		ficha: faltando.length ? null : F,
		fichaTexto: txt,
		faltando,
		suposicoes: sup,
		resumo: {
			tipo,
			polos,
			ranhuras: Z,
			potenciaCv: pot ? pot.cv : 0,
			gerador: !!pot && pot.unidade === "kva"
		}
	};
}
export { calcularFicha, calcularNucleo, conferirFaltas, ehGerador, ehVentilador, escolherFio, fichaTextoParaEntrada, lerCapacitor, lerMotorSalvo, lerRegistroAcervo, listaTensoes, textoFio };
