<script setup lang="ts">
// Editor: trabalha numa CÓPIA (Cancelar desfaz tudo). Música de outra pessoa
// sem permissão: salvar vira sugestão, como no app.
// Dois modos, como no app: Texto (colar/digitar a cifra) e Acordes (arrastar
// acordes da paleta p/ cima da sílaba, mover, trocar, organizar seções).
import { ref, computed, watch, nextTick, onMounted, onUnmounted } from 'vue';
import { avisar, avisarErro } from '../avisos';
import Carregando from '../components/Carregando.vue';
import AppBar from '../components/AppBar.vue';
import ChordChart from '../components/ChordChart.vue';
import Prompt from '../components/Prompt.vue';
import { voltar, trocar, segurarSaida } from '../nav';
import * as be from '../backend';
import { sugerir, nomeDe as nomeGrupo } from '../cloud';
import { acervo, salvarA, sugerirA, podeEditarA, minhaRepetida, nomeDe as nomeAcervo, rotulo } from '../acervo';
import { arrumarTom, mesmaMusica, validar, type Problemas } from '../validar';
import { rascunho } from '../rascunho';
import {
  cifraEmCima, importText, suggestKey, detectMeta, isChordSymbol, arrumarAcorde, campoHarmonico, copiarAcordes,
} from '../chordEngine';
import { buscarLetras, paraSecoes, type LetraAchada } from '../letras';
import type { Song, Section, SongLine, Chord } from '../types';

const props = defineProps<{ id: string; nova?: boolean; acervo?: boolean }>();

const origem = props.acervo ? acervo.musicas[props.id] : props.nova ? rascunho.value : be.songById(props.id);
const nomeDe = (e: string) => (props.acervo ? nomeAcervo(e) : nomeGrupo(e));
const s = ref<Song | null>(origem ? JSON.parse(JSON.stringify(origem)) : null);
// O texto mostra o acorde em cima da letra. Se não foi mexido, a cifra fica
// como estava: a ida e volta pelo texto pode mover um acorde grudado no outro.
let gerado = { texto: '', secs: '[]' };
function gerar(sections: Section[]): string {
  gerado = { texto: cifraEmCima(sections), secs: JSON.stringify(sections) };
  return gerado.texto;
}
const secoesDe = (t: string): Section[] => (t === gerado.texto ? JSON.parse(gerado.secs) : importText(t));
const texto = ref(origem ? gerar(origem.sections) : '');
const tag = ref('');
const sugestao = computed(() => !props.nova && !!origem &&
  !(props.acervo ? podeEditarA(origem) : be.podeEditarSong(origem)));
const pedirNota = ref(false);
const naoSalvou = ref(false);

const previa = computed<Song | null>(() => (s.value ? { ...s.value, sections: secoesDe(texto.value) } : null));

function addTag() {
  const t = tag.value.trim().toLowerCase();
  if (t && s.value && !s.value.tags.includes(t)) s.value.tags.push(t);
  tag.value = '';
}

// ---- tap tempo ----
let taps: number[] = [];
function tapTempo() {
  const agora = performance.now();
  if (taps.length && agora - taps[taps.length - 1] > 2000) taps = [];
  taps.push(agora);
  if (taps.length >= 2 && s.value) {
    const media = (taps[taps.length - 1] - taps[0]) / (taps.length - 1);
    s.value.bpm = Math.round(60000 / media);
  }
  if (taps.length > 6) taps.shift();
}

// ---- desfazer (agrupa digitação seguida) ----
const historico = ref<string[]>([]);
let desfazendo = false, rajada = 0;
watch(texto, (_v, antes) => {
  if (desfazendo) return;
  if (!rajada) {
    historico.value.push(antes);
    if (historico.value.length > 40) historico.value.shift();
  }
  clearTimeout(rajada);
  rajada = window.setTimeout(() => (rajada = 0), 800);
});
function desfazer() {
  const t = historico.value.pop();
  if (t === undefined) return;
  desfazendo = true;
  digitando.value = null;
  texto.value = t;
  if (modo.value === 'acordes') secs.value = secoesDe(t);
  nextTick(() => (desfazendo = false));
}

async function copiar() {
  try { await navigator.clipboard.writeText(texto.value); avisar('Cifra copiada (texto)'); }
  catch { avisarErro('Não deu p/ copiar'); }
}

// ---- modo Acordes ----
const modo = ref<'texto' | 'acordes'>('acordes');
const secs = ref<Section[]>(secoesDe(texto.value));
// sem cifra ainda: a tela começa pelo campo de colar
const vazio = computed(() => modo.value === 'acordes' && !secs.value.length);
const colado = ref('');
/** O que foi colado/digitado no campo vira a cifra, na mesma tela. */
function usarColado() {
  const t = colado.value;
  if (!t.trim()) return;
  colado.value = '';
  aplicarMeta(t);
  let l = importText(t);
  // só letra, sem nome de parte: cada estrofe vira uma parte (e o que repete,
  // refrão), p/ dar p/ copiar os acordes de uma p/ outra
  if (l.every((x) => !x.name && !temAcordes(x)))
    l = paraSecoes(l.flatMap((x) => x.lines.map((y) => y.lyric)).join('\n'));
  secs.value = l;
  acharTom(l);
  mudou();
}
function aoColarTexto() {
  // depois que o navegador puser o texto no campo; uma linha só pode ser o começo
  setTimeout(() => { if (colado.value.trim().includes('\n')) usarColado(); });
}
function setModo(m: 'texto' | 'acordes') {
  usarColado();
  if (m === modo.value) return;
  // "Tom: G" e afins somem do texto ao virar cifra: guarda nos campos antes
  if (m === 'acordes') { aplicarMeta(texto.value); secs.value = secoesDe(texto.value); acharTom(secs.value); }
  modo.value = m;
  armado.value = '';
}
// toda mudança no visual vira texto (é o texto que salva)
function mudou() {
  digitando.value = null;
  clearTimeout(rajada); rajada = 0;
  texto.value = gerar(secs.value);
}

// Acorde depois do fim da letra: a letra ganha espaços até ele (é assim que o
// app e o texto guardam). Na tela os espaços não aparecem no campo.
function ajustar(l: SongLine) {
  l.lyric = l.lyric.trimEnd().padEnd(Math.max(0, ...l.chords.map((c) => c.idx)));
}
// o que está no campo enquanto se digita (com o espaço do fim, se houver)
const digitando = ref<{ si: number; li: number; v: string } | null>(null);
const letraDe = (l: SongLine, si: number, li: number) =>
  (digitando.value?.si === si && digitando.value.li === li ? digitando.value.v : l.lyric.trimEnd());
// digitando a letra: os acordes andam junto com a sílaba deles.
// Agrupa no desfazer como no modo texto.
function digitouLetra(e: Event, si: number, li: number) {
  const el = e.target as HTMLInputElement, l = secs.value[si].lines[li];
  const antes = letraDe(l, si, li), v = el.value;
  // o que saiu (ini..fimA) e o que entrou (ini..fimV), pela posição do cursor
  const fimV = el.selectionStart ?? v.length;
  const fimA = Math.max(0, antes.length - (v.length - fimV));
  let ini = 0;
  while (ini < Math.min(fimA, fimV) && antes[ini] === v[ini]) ini++;
  for (const c of l.chords) {
    if (c.idx < ini || fimA >= antes.length && c.idx >= fimA) continue; // no fim da letra nada anda
    c.idx = c.idx >= fimA ? c.idx + fimV - fimA : ini;
  }
  digitando.value = { si, li, v };
  l.lyric = v;
  ajustar(l);
  texto.value = gerar(secs.value);
}

// ---- escrever a letra aqui mesmo: Enter parte a linha, Apagar no começo junta ----
function irPara(si: number, li: number, pos: number) {
  nextTick(() => {
    const el = document.querySelector<HTMLInputElement>(`.vl[data-si="${si}"][data-li="${li}"] input`);
    el?.focus();
    el?.setSelectionRange(pos, pos);
  });
}
function teclaLetra(e: KeyboardEvent, si: number, li: number) {
  if (e.isComposing || armado.value) return;
  const el = e.target as HTMLInputElement, ls = secs.value[si].lines, l = ls[li];
  const v = letraDe(l, si, li), ini = el.selectionStart ?? v.length, fim = el.selectionEnd ?? ini;
  if (e.key === 'Enter') {
    e.preventDefault();
    // no fim da letra os acordes que passam dela ficam na linha de cima
    const vao = fim >= v.length ? [] : l.chords.filter((c) => c.idx >= fim);
    const nova: SongLine = { lyric: v.slice(fim), chords: vao.map((c) => ({ sym: c.sym, idx: c.idx - fim })) };
    l.chords = l.chords.filter((c) => !vao.includes(c));
    for (const c of l.chords) if (c.idx > ini && c.idx < fim) c.idx = ini;
    l.lyric = v.slice(0, ini);
    ajustar(l);
    ajustar(nova);
    ls.splice(li + 1, 0, nova);
    mudou();
    irPara(si, li + 1, 0);
  } else if (e.key === 'Backspace' && ini === 0 && fim === 0 && li > 0) {
    e.preventDefault();
    const cima = ls[li - 1], ate = cima.lyric.trimEnd().length;
    for (const c of l.chords) cima.chords.push({ sym: c.sym, idx: c.idx + ate });
    cima.lyric = cima.lyric.trimEnd() + v;
    ajustar(cima);
    ls.splice(li, 1);
    mudou();
    irPara(si, li - 1, ate);
  } else if (e.key === 'ArrowUp' && li > 0) {
    e.preventDefault();
    irPara(si, li - 1, ini);
  } else if (e.key === 'ArrowDown' && li < ls.length - 1) {
    e.preventDefault();
    irPara(si, li + 1, ini);
  }
}
/** Colar várias linhas dentro da cifra: entram ali, com os acordes delas. */
function colarNaLinha(e: ClipboardEvent, si: number, li: number) {
  const t = e.clipboardData?.getData('text/plain') ?? '';
  if (!t.trim().includes('\n')) return; // uma linha: o campo cuida
  e.preventDefault();
  const novas = importText(t), ls = secs.value[si].lines, l = ls[li];
  if (!novas.length) return;
  const juntas = novas[0].name ? [] : novas.shift()!.lines;
  const vazia = !l.lyric.trim() && !l.chords.length && juntas.length;
  ls.splice(vazia ? li : li + 1, vazia ? 1 : 0, ...juntas);
  secs.value.splice(si + 1, 0, ...novas);
  mudou();
}
function tirarLinha(si: number, li: number) {
  secs.value[si].lines.splice(li, 1);
  mudou();
}

const PALETA = ['C', 'D', 'E', 'F', 'G', 'A', 'B', 'Cm', 'Dm', 'Em', 'Fm', 'Gm', 'Am', 'Bm',
  'C7', 'D7', 'E7', 'G7', 'A7', 'B7', 'Cmaj7', 'Dm7', 'Em7', 'Gsus4'];
const extras = ref<string[]>([]);
// os do tom (campo harmônico) e os desta música primeiro
const doTom = computed(() => new Set(campoHarmonico(s.value?.key ?? '')));
const paleta = computed(() => {
  const da = new Set<string>();
  for (const sec of secs.value) for (const l of sec.lines) for (const c of l.chords) if (isChordSymbol(c.sym)) da.add(c.sym);
  return [...new Set([...extras.value, ...doTom.value, ...da, ...PALETA])];
});
const novoAcorde = ref(false);
function addExtra(digitado: string) {
  novoAcorde.value = false;
  const v = arrumarAcorde(digitado);
  if (v && !extras.value.includes(v)) extras.value.unshift(v);
  if (v) armado.value = v;
}

// sem arrastar (toque): clica no acorde da paleta e depois na sílaba
const armado = ref('');

// posição em colunas: a letra é monoespaçada, então 1 caractere = 1ch
const medida = ref<HTMLElement | null>(null);
const larguraChar = () => (medida.value ? medida.value.getBoundingClientRect().width / 10 : 9.6);
/** Coluna (com fração) de um ponto da tela dentro da linha. */
const colunaEm = (x: number, el: HTMLElement) =>
  (x - el.getBoundingClientRect().left + el.scrollLeft - 12) / larguraChar(); // 12 = padding da linha

// acordes sem encostar um no outro (empurra p/ direita), em ch
function posicoes(l: SongLine): Map<Chord, number> {
  const m = new Map<Chord, number>();
  let dir = -1e9;
  for (const c of [...l.chords].sort((a, b) => a.idx - b.idx)) {
    const x = Math.max(Math.min(c.idx, l.lyric.length), dir + 1);
    m.set(c, x);
    dir = x + c.sym.length;
  }
  return m;
}

// ---- arrastar (mouse, dedo ou caneta) ----
// O arrastar do HTML não existe no toque; com pointer events é um só p/ todos.
interface Arrasto { sym: string; de?: { si: number; li: number; ci: number } }
const arrasto = ref<(Arrasto & { x: number; y: number }) | null>(null);
const alvo = ref<{ si: number; li: number; col: number } | null>(null);
let pego: (Arrasto & { id: number; x0: number; y0: number; x: number; y: number; dx: number; sobe: number; saiu?: boolean }) | null = null;
let arrastou = false, quadro = 0;

function pegar(e: PointerEvent, a: Arrasto) {
  if (e.button !== 0 || pego) return;
  arrastou = false;
  const el = e.currentTarget as HTMLElement;
  // acorde já posto: guarda onde foi pego, p/ não pular ao começar
  const dx = a.de ? e.clientX - el.getBoundingClientRect().left - 1 : larguraChar() / 2;
  // no toque o alvo fica acima do dedo, senão ele tapa a letra
  pego = { ...a, id: e.pointerId, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, dx, sobe: e.pointerType === 'mouse' ? 0 : 36 };
  el.setPointerCapture(e.pointerId);
}
function mover(e: PointerEvent) {
  if (!pego || e.pointerId !== pego.id) return;
  pego.x = e.clientX;
  pego.y = e.clientY;
  if (!arrasto.value) {
    if (Math.hypot(pego.x - pego.x0, pego.y - pego.y0) < 7) return;
    arrastou = true;
    armado.value = '';
    quadro = requestAnimationFrame(rolarNaBorda);
  }
  mirar();
}
// no celular o dedo na beirada da tela passa da linha: vale a linha ao lado
const linhaEm = (x: number, y: number) => document
  .elementFromPoint(Math.max(30, Math.min(window.innerWidth - 30, x)), y)?.closest<HTMLElement>('.vl');
function mirar() {
  if (!pego) return;
  const y = pego.y - pego.sobe;
  arrasto.value = { sym: pego.sym, de: pego.de, x: pego.x, y };
  const el = linhaEm(pego.x, y);
  alvo.value = el ? {
    si: Number(el.dataset.si), li: Number(el.dataset.li),
    col: Math.max(0, Math.round(colunaEm(pego.x - pego.dx, el))),
  } : null;
}
// perto da borda: rola a página (ou a linha comprida) p/ alcançar o resto
function rolarNaBorda() {
  if (!pego || !arrasto.value) return;
  const y = pego.y - pego.sobe, fundo = window.innerHeight - 90;
  const borda = y < 90 ? -8 : y > fundo - 40 && y < fundo ? 8 : 0;
  // quem sai da paleta passa pela borda de baixo: só vale depois de sair dela
  if (!borda && y < fundo) pego.saiu = true;
  if (borda && pego.saiu) window.scrollBy(0, borda);
  const el = linhaEm(pego.x, y);
  if (el) {
    const r = el.getBoundingClientRect();
    if (pego.x > r.right - 28 && el.scrollLeft < el.scrollWidth - el.clientWidth - 1) el.scrollLeft += 5;
    else if (pego.x < r.left + 28 && el.scrollLeft > 0) el.scrollLeft -= 5;
  }
  mirar();
  quadro = requestAnimationFrame(rolarNaBorda);
}
function largar() {
  cancelAnimationFrame(quadro);
  pego = null;
  arrasto.value = alvo.value = null;
}
function soltar(e: PointerEvent) {
  if (!pego || e.pointerId !== pego.id) return;
  const a = arrasto.value, t = alvo.value;
  largar();
  if (!a || !t) return; // fora de uma linha: fica como estava
  const l = secs.value[t.si].lines[t.li];
  if (a.de) {
    const o = secs.value[a.de.si].lines[a.de.li];
    o.chords.splice(a.de.ci, 1);
    ajustar(o);
  }
  l.chords.push({ sym: a.sym, idx: t.col });
  ajustar(l);
  mudou();
}
const escArrasto = (e: KeyboardEvent) => { if (e.key === 'Escape' && pego) largar(); };
onMounted(() => document.addEventListener('keydown', escArrasto));
onUnmounted(() => { largar(); document.removeEventListener('keydown', escArrasto); });

function cliqueLinha(e: MouseEvent, si: number, li: number) {
  if (!armado.value) return;
  e.preventDefault();
  const l = secs.value[si].lines[li];
  // a letra debaixo do dedo, não a mais próxima da borda
  const idx = Math.max(0, Math.floor(colunaEm(e.clientX, e.currentTarget as HTMLElement)));
  const ja = l.chords.find((c) => c.idx === idx);
  if (ja) ja.sym = armado.value; // outro acorde na mesma letra: troca
  else l.chords.push({ sym: armado.value, idx });
  ajustar(l);
  mudou();
}
function cliqueAcorde(si: number, li: number, ci: number) {
  if (arrastou) { arrastou = false; return; } // o clique que vem depois de arrastar
  if (armado.value) { secs.value[si].lines[li].chords[ci].sym = armado.value; mudou(); return; }
  editando.value = { si, li, ci };
}
function cliquePaleta(c: string) {
  if (arrastou) { arrastou = false; return; }
  armado.value = armado.value === c ? '' : c;
}

const editando = ref<{ si: number; li: number; ci: number } | null>(null);
function salvarAcorde(v: string) {
  const e = editando.value!;
  editando.value = null;
  if (v) { secs.value[e.si].lines[e.li].chords[e.ci].sym = arrumarAcorde(v); mudou(); }
}
function apagarAcorde() {
  const e = editando.value!;
  editando.value = null;
  const l = secs.value[e.si].lines[e.li];
  l.chords.splice(e.ci, 1);
  ajustar(l);
  mudou();
}

const renomear = ref<number | null>(null);
function nomeSecao(v: string) {
  secs.value[renomear.value!].name = v;
  renomear.value = null;
  mudou();
}
function moverSecao(si: number, d: number) {
  const l = secs.value, j = si + d;
  if (j < 0 || j >= l.length) return;
  [l[si], l[j]] = [l[j], l[si]];
  mudou();
}
function duplicarSecao(si: number) {
  secs.value.splice(si + 1, 0, JSON.parse(JSON.stringify(secs.value[si])));
  mudou();
}
function apagarSecao(si: number) {
  secs.value.splice(si, 1);
  mudou();
}
function novaSecao() {
  secs.value.push({ name: 'Nova seção', lines: [{ lyric: '', chords: [] }] });
  mudou();
}
const menuSec = ref<number | null>(null);

// ---- copiar acordes de outra parte (estrofes com a mesma melodia) ----
const temAcordes = (sec: Section) => sec.lines.some((l) => l.chords.length);
const copiandoPara = ref<number | null>(null);
const fontes = computed(() => copiandoPara.value === null ? []
  : secs.value.map((sec, i) => ({ sec, i })).filter((x) => x.i !== copiandoPara.value && temAcordes(x.sec)));
const primeiraLinha = (sec: Section) => (sec.lines.find((l) => l.lyric.trim()) ?? sec.lines[0])?.lyric.trim() ?? '';
function copiarDe(de: number) {
  const dst = secs.value[copiandoPara.value!];
  copiandoPara.value = null;
  if (temAcordes(dst) && !confirm('Trocar os acordes desta parte? Os que já estão aqui saem.')) return;
  // linha a linha, pulando as vazias dos dois lados
  const a = secs.value[de].lines.filter((l) => l.lyric.trim() || l.chords.length);
  const b = dst.lines.filter((l) => l.lyric.trim());
  for (let i = 0; i < b.length && i < a.length; i++) b[i].chords = copiarAcordes(a[i], b[i]);
  mudou();
}

// ---- buscar letra (LRCLIB) ----
const buscandoLetra = ref(false);
const termoLetra = ref('');
const letras = ref<LetraAchada[] | null>(null);
const vendoLetra = ref<LetraAchada | null>(null);
const carregandoLetra = ref(false);
const erroLetra = ref('');
// ---- importar de imagem (print ou foto): OCR no navegador ----
const arquivoImg = ref<HTMLInputElement | null>(null);
const lendoImagem = ref<number | null>(null); // progresso 0..1; null = parado
async function lerImagem(img: Blob) {
  if (lendoImagem.value !== null) return;
  const temAlgo = texto.value.trim() !== '';
  if (temAlgo && !confirm('Trocar a cifra atual pelo que for lido da imagem?')) return;
  lendoImagem.value = 0;
  try {
    const { lerCifraDeImagem } = await import('../ocrCifra');
    const lido = await lerCifraDeImagem(img, (p) => (lendoImagem.value = p));
    if (!lido.trim()) { avisarErro('Não achei texto nessa imagem'); return; }
    texto.value = lido;
    modo.value = 'texto';
    armado.value = '';
    lidoDeImagem.value = true;
  } catch (e) {
    avisarErro(`Não deu p/ ler a imagem: ${(e as Error).message}`);
  } finally {
    lendoImagem.value = null;
  }
}
const lidoDeImagem = ref(false);
function escolheuImagem(e: Event) {
  const f = (e.target as HTMLInputElement).files?.[0];
  (e.target as HTMLInputElement).value = '';
  if (f) lerImagem(f);
}
// colar um print (Ctrl+V) em qualquer lugar do editor também lê
function aoColar(e: ClipboardEvent) {
  const item = [...(e.clipboardData?.items ?? [])].find((i) => i.type.startsWith('image/'));
  const f = item?.getAsFile();
  if (!f) return;
  e.preventDefault();
  lerImagem(f);
}
onMounted(() => document.addEventListener('paste', aoColar));
onUnmounted(() => document.removeEventListener('paste', aoColar));

function abrirBuscaLetra() {
  const t = s.value!.title.trim();
  termoLetra.value = [t && t !== 'Nova música' ? t : '', s.value!.artist.trim()].filter(Boolean).join(' ');
  letras.value = null;
  vendoLetra.value = null;
  erroLetra.value = '';
  buscandoLetra.value = true;
  if (termoLetra.value) procurarLetra();
}
async function procurarLetra() {
  carregandoLetra.value = true;
  erroLetra.value = '';
  vendoLetra.value = null;
  try { letras.value = await buscarLetras(termoLetra.value); }
  catch (e) { erroLetra.value = `Não deu p/ buscar (precisa de internet): ${(e as Error).message}`; }
  finally { carregandoLetra.value = false; }
}
function usarLetra(l: LetraAchada) {
  const x = s.value!;
  const temLetra = secoesDe(texto.value).some((sec) => sec.lines.some((li) => li.lyric.trim()));
  if (temLetra && !confirm('Trocar a letra? A letra e os acordes que já estão aqui saem.')) return;
  buscandoLetra.value = false;
  secs.value = paraSecoes(l.letra);
  if (!x.title.trim() || x.title === 'Nova música') x.title = l.titulo;
  if (!x.artist.trim()) x.artist = l.artista;
  modo.value = 'acordes';
  armado.value = '';
  mudou();
}

// ---- sair sem salvar: pergunta antes de jogar a cifra fora ----
const retrato = () => JSON.stringify([s.value, texto.value, colado.value]);
const inicial = retrato();
const descartar = ref(false);
let podeSair = false;
segurarSaida(() => {
  if (podeSair || !s.value || retrato() === inicial) return false;
  descartar.value = true;
  return true;
});
onUnmounted(() => segurarSaida(null));
function sairSemSalvar() {
  descartar.value = false;
  podeSair = true;
  voltar();
}

function aplicarMeta(t: string) {
  const x = s.value!;
  // "Tom: G", "Capo 2", {title: ...} no texto colado preenchem os campos
  const meta = detectMeta(t);
  if (meta.title && (!x.title.trim() || x.title === 'Nova música')) x.title = meta.title;
  if (meta.artist && !x.artist.trim()) x.artist = meta.artist;
  if (meta.capo !== undefined) x.capo = meta.capo;
  if (meta.key) x.key = meta.key;
}
function acharTom(l: Section[]) {
  const x = s.value!;
  if (x.key.trim() && x.key.trim() !== 'C') return;
  const k = suggestKey(l);
  if (k) x.key = k;
}

function montar(): Song {
  usarColado();
  const x = s.value!;
  aplicarMeta(texto.value);
  x.sections = secoesDe(texto.value);
  acharTom(x.sections);
  x.title = x.title.trim();
  x.artist = x.artist.trim();
  x.key = arrumarTom(x.key);
  return x;
}

// o que impede de salvar, ao lado de cada campo; some quando a pessoa corrige
const problemas = ref<Problemas>({});
const repetida = ref<Song | null>(null);
watch(() => s.value && [s.value.title, s.value.key, s.value.capo, s.value.bpm], () => { problemas.value = {}; });
watch(texto, () => { problemas.value = {}; });
function podeSalvar(): boolean {
  const x = montar();
  const p = validar(x);
  // montar() mexe nos campos; mostra depois que os watch acima rodarem
  if (Object.keys(p).length) {
    nextTick(() => {
      problemas.value = p;
      nextTick(() => document.querySelector('.erro-campo')?.scrollIntoView({ block: 'center' }));
    });
    return false;
  }
  // só quando o nome é novo: quem já tinha duas com o mesmo nome segue editando
  if (!sugestao.value && (props.nova || !origem || !mesmaMusica(origem, x)) && !x.obra) {
    repetida.value = minhaRepetida(x) ?? null;
    if (repetida.value) return false;
  }
  return true;
}
function abrirRepetida() {
  const id = repetida.value!.id;
  repetida.value = null;
  podeSair = true;
  if (props.nova) rascunho.value = null;
  trocar({ nome: 'musica', id });
}

// clique repetido em Salvar voltava várias telas e podia sair do site antes de gravar
let salvou = false;
function salvar() {
  if (salvou || !podeSalvar()) return;
  if (sugestao.value) { pedirNota.value = true; return; }
  if (!(props.acervo ? salvarA(montar()) : be.salvarSong(montar()))) {
    naoSalvou.value = true;
    return;
  }
  salvou = podeSair = true;
  if (props.nova) rascunho.value = null;
  voltar();
}

async function enviar(nota: string) {
  pedirNota.value = false;
  if (salvou) return;
  salvou = true;
  const r = await (props.acervo ? sugerirA : sugerir)(montar(), nota);
  if (r === 'falhou') { salvou = false; return; }
  podeSair = true;
  voltar();
}
</script>

<template>
  <div v-if="!s" class="empty">Música não encontrada</div>
  <div v-else @click="menuSec = null">
    <AppBar :titulo="sugestao ? 'Sugerir mudança' : props.nova ? 'Nova música' : 'Editar'"
      :sub="props.acervo && origem ? `Acervo — ${rotulo(origem)}` : ''">
      <button class="icon-btn" title="Desfazer" aria-label="Desfazer" :disabled="!historico.length" @click="desfazer"><span aria-hidden="true" class="ms">undo</span></button>
      <button class="icon-btn" title="Importar de imagem (ou cole um print com Ctrl+V)" aria-label="Importar de imagem"
        :disabled="lendoImagem !== null" @click="arquivoImg?.click()"><span aria-hidden="true" class="ms">document_scanner</span></button>
      <input ref="arquivoImg" type="file" accept="image/*" hidden @change="escolheuImagem" />
      <button class="icon-btn" title="Buscar letra" aria-label="Buscar letra" @click="abrirBuscaLetra"><span aria-hidden="true" class="ms">lyrics</span></button>
      <button class="icon-btn" title="Copiar como texto" aria-label="Copiar como texto" @click="copiar"><span aria-hidden="true" class="ms">content_copy</span></button>
      <button class="btn text cancelar" @click="voltar">Cancelar</button>
      <button class="btn" @click="salvar">
        <span aria-hidden="true" class="ms">{{ sugestao ? 'outgoing_mail' : 'check' }}</span>{{ sugestao ? 'Enviar sugestão' : 'Salvar' }}
      </button>
    </AppBar>
    <div class="wrap">
      <div v-if="sugestao" class="banner">
        Esta música é de {{ origem!.donoNome || nomeDe(origem!.dono) }}. O que você mudar vai como sugestão —
        {{ origem!.donoNome || nomeDe(origem!.dono) }} aceita ou não.
      </div>
      <p v-if="naoSalvou" class="error">Não salvou: a sua biblioteca não está conectada. Não feche esta tela;
        espere um pouco e toque em Salvar de novo.</p>
      <div v-if="lendoImagem !== null" class="banner">
        Lendo a imagem… {{ Math.round(lendoImagem * 100) }}% (na primeira vez baixa o leitor, demora um pouco mais)
      </div>
      <div v-else-if="lidoDeImagem" class="banner">
        Lido da imagem: confira os acordes e a letra na prévia antes de salvar.
        <button class="btn text" @click="lidoDeImagem = false">Ok</button>
      </div>

      <input v-model="s.title" class="titulo" placeholder="Título da música" v-foco="!!props.nova" :aria-invalid="!!problemas.titulo" />
      <p v-if="problemas.titulo" class="error erro-campo" role="alert">{{ problemas.titulo }}</p>
      <div class="linha">
        <input v-model="s.artist" placeholder="Artista" class="grow" />
        <label class="mini">Tom<input v-model="s.key" :aria-invalid="!!problemas.tom" @blur="s.key = arrumarTom(s.key)" /></label>
        <!-- 0 = sem capo / sem BPM: campo vazio em vez de "0" -->
        <label class="mini">Capo<input :value="s.capo || ''" type="number" min="0" max="12" :aria-invalid="!!problemas.capo" placeholder="—"
          @input="s.capo = Number(($event.target as HTMLInputElement).value) || 0" /></label>
        <label class="mini">BPM<input :value="s.bpm || ''" type="number" min="20" max="300" :aria-invalid="!!problemas.bpm" placeholder="—"
          @input="s.bpm = Number(($event.target as HTMLInputElement).value) || 0" /></label>
        <button class="btn outlined tap" title="Toque no ritmo da música" @click="tapTempo">
          <span aria-hidden="true" class="ms">touch_app</span>Tap tempo</button>
      </div>
      <template v-for="p in [problemas.tom, problemas.capo, problemas.bpm]" :key="p">
        <p v-if="p" class="error erro-campo" role="alert">{{ p }}</p>
      </template>
      <div class="chips tags">
        <button v-for="t in s.tags" :key="t" class="chip" @click="s.tags = s.tags.filter((x) => x !== t)">
          {{ t }}<span aria-hidden="true" class="ms">close</span>
        </button>
        <input v-model="tag" placeholder="+ tag" class="tag-in" @keyup.enter="addTag" @blur="addTag" />
      </div>
      <input v-model="s.notes" placeholder="Anotações (ex.: entra suave, repete 2x)" class="full" />


      <p v-if="problemas.cifra" class="error erro-campo" role="alert">{{ problemas.cifra }}</p>
      <div class="modos">
        <button class="seg" :class="{ on: modo === 'acordes' }" @click="setModo('acordes')">
          <span aria-hidden="true" class="ms">piano</span>Letra e acordes</button>
        <button class="seg" :class="{ on: modo === 'texto' }" @click="setModo('texto')">
          <span aria-hidden="true" class="ms">notes</span>Texto</button>
      </div>

      <template v-if="modo === 'texto'">
        <p class="faint dica">
          Cifra: acordes acima da letra (cole do Cifra Club) ou <code>[G]</code> antes da sílaba;
          <code>#Refrão</code> = seção.
        </p>
        <div class="split">
          <textarea v-model="texto" spellcheck="false" placeholder="Cole a cifra aqui…"></textarea>
          <div class="previa card">
            <div class="faint lbl">Prévia</div>
            <ChordChart v-if="previa && previa.sections.length" :song="previa" :fonte="0.8" />
            <div v-else class="faint">A prévia aparece aqui…</div>
          </div>
        </div>
      </template>

      <div v-else-if="vazio" class="card comeco">
        <textarea v-model="colado" class="colar" spellcheck="false" aria-label="Letra ou cifra"
          placeholder="Cole aqui a letra ou a cifra inteira (do Cifra Club, por exemplo), ou escreva a letra." @paste="aoColarTexto"></textarea>
        <div class="linha">
          <button v-if="colado.trim()" class="btn" @click="usarColado">
            <span aria-hidden="true" class="ms">piano</span>Pôr os acordes</button>
          <template v-else>
            <button class="btn tonal" @click="abrirBuscaLetra"><span aria-hidden="true" class="ms">lyrics</span>Buscar letra</button>
            <button class="btn tonal" :disabled="lendoImagem !== null" @click="arquivoImg?.click()">
              <span aria-hidden="true" class="ms">document_scanner</span>Ler de uma imagem</button>
          </template>
        </div>
      </div>

      <template v-else>
        <p class="faint dica">
          Toque num acorde da paleta e depois na sílaba, ou arraste ele até lá. Vale também depois do fim da
          letra. Arraste um acorde da cifra p/ mover; toque nele p/ trocar ou excluir. Na letra, dá p/ escrever, colar e quebrar linha com Enter.
        </p>
        <span ref="medida" class="medida">MMMMMMMMMM</span>
        <div v-for="(sec, si) in secs" :key="si" class="card secao">
          <div class="sec-topo">
            <button class="sec-nome" @click="renomear = si">{{ sec.name ? sec.name.toUpperCase() : '(sem nome)' }}</button>
            <button class="icon-btn" title="Subir" aria-label="Subir" :disabled="si === 0" @click="moverSecao(si, -1)"><span aria-hidden="true" class="ms">arrow_upward</span></button>
            <button class="icon-btn" title="Descer" aria-label="Descer" :disabled="si === secs.length - 1" @click="moverSecao(si, 1)"><span aria-hidden="true" class="ms">arrow_downward</span></button>
            <div class="menu-wrap">
              <button class="icon-btn" title="Mais" aria-label="Mais" @click.stop="menuSec = menuSec === si ? null : si"><span aria-hidden="true" class="ms">more_vert</span></button>
              <div v-if="menuSec === si" class="menu" @click.stop="menuSec = null">
                <button @click="renomear = si"><span aria-hidden="true" class="ms">edit</span>Renomear</button>
                <button v-if="secs.some((x, i) => i !== si && temAcordes(x))" @click="copiandoPara = si">
                  <span aria-hidden="true" class="ms">format_paint</span>Copiar acordes de outra parte</button>
                <button @click="duplicarSecao(si)"><span aria-hidden="true" class="ms">content_copy</span>Duplicar</button>
                <button @click="apagarSecao(si)"><span aria-hidden="true" class="ms">delete</span>Excluir</button>
              </div>
            </div>
          </div>
          <div v-for="(l, li) in sec.lines" :key="li" class="vl" :class="{ sobre: alvo?.si === si && alvo.li === li, armado }"
            :data-si="si" :data-li="li" @click="cliqueLinha($event, si, li)">
            <div class="vac">
              <span v-if="alvo?.si === si && alvo.li === li" class="mira" :style="{ left: alvo.col + 'ch' }"></span>
              <span v-for="[c, x] in posicoes(l)" :key="l.chords.indexOf(c) + c.sym" class="vch" :style="{ left: x + 'ch' }"
                :class="{ saindo: arrasto?.de?.si === si && arrasto.de.li === li && arrasto.de.ci === l.chords.indexOf(c) }"
                title="Arraste p/ mover; clique p/ trocar"
                @pointerdown="pegar($event, { sym: c.sym, de: { si, li, ci: l.chords.indexOf(c) } })"
                @pointermove="mover" @pointerup="soltar" @pointercancel="largar"
                @click.stop="cliqueAcorde(si, li, l.chords.indexOf(c))">{{ c.sym }}</span>
            </div>
            <input :value="letraDe(l, si, li)" class="vletra" spellcheck="false" :placeholder="l.chords.length ? '(só acordes)' : '(linha vazia)'"
              :style="{ width: `max(100%, ${l.lyric.length + 2}ch)` }" :readonly="!!armado"
              @input="digitouLetra($event, si, li)" @blur="digitando = null"
              @keydown="teclaLetra($event, si, li)" @paste="colarNaLinha($event, si, li)" />
            <button v-if="!l.lyric.trim() && !l.chords.length && sec.lines.length > 1 && !armado" class="icon-btn tira"
              title="Tirar linha vazia" aria-label="Tirar linha vazia" @click.stop="tirarLinha(si, li)">
              <span aria-hidden="true" class="ms">close</span></button>
          </div>
          <button class="btn text" @click="sec.lines.push({ lyric: '', chords: [] }); mudou()">
            <span aria-hidden="true" class="ms">add</span>linha</button>
        </div>
        <button class="btn tonal" @click="novaSecao"><span aria-hidden="true" class="ms">add</span>Adicionar seção</button>

        <div class="paleta">
          <span class="plbl">Acordes</span>
          <div class="pchips">
            <button v-for="c in paleta" :key="c" class="chip pc" :class="{ on: armado === c, tom: doTom.has(c) }"
              @pointerdown="pegar($event, { sym: c })" @pointermove="mover" @pointerup="soltar" @pointercancel="largar"
              @click="cliquePaleta(c)">{{ c }}</button>
            <button class="chip" title="Outro acorde" @click="novoAcorde = true"><span aria-hidden="true" class="ms">add</span></button>
          </div>
          <button v-if="armado" class="btn text" @click="armado = ''">Soltar {{ armado }}</button>
        </div>
        <div v-if="arrasto" class="voando" :style="{ left: arrasto.x + 'px', top: arrasto.y + 'px' }">{{ arrasto.sym }}</div>
      </template>
    </div>
    <Prompt v-if="descartar" titulo="Sair sem salvar?" texto="O que você mudou nesta cifra vai se perder."
      sem-campo ok="Sair sem salvar" cancelar="Continuar editando" @fechar="descartar = false" @ok="sairSemSalvar" />
    <Prompt v-if="repetida" titulo="Você já tem esta música" sem-campo ok="Abrir a que já existe" cancelar="Voltar"
      :texto="`“${repetida.title}”${repetida.artist ? ` (${repetida.artist})` : ''} já está nas suas músicas, então não salvei outra igual. Se for outra música, mude o título ou preencha o artista. Se abrir a que já existe, o que está nesta tela se perde.`"
      @fechar="repetida = null" @ok="abrirRepetida" />
    <Prompt v-if="pedirNota" titulo="Enviar sugestão" dica="Recado p/ o dono (opcional) — ex.: acorde errado no refrão"
      ok="Enviar" @fechar="pedirNota = false" @ok="enviar" />
    <!-- copiar acordes: de qual parte -->
    <div v-if="copiandoPara !== null" class="scrim center" @click.self="copiandoPara = null">
      <div class="dialog">
        <h3>Copiar acordes de qual parte?</h3>
        <button v-for="f in fontes" :key="f.i" class="opcao" @click="copiarDe(f.i)">
          <b>{{ f.sec.name || '(sem nome)' }}</b> — {{ primeiraLinha(f.sec) }}</button>
        <div class="actions"><button class="btn text" @click="copiandoPara = null">Cancelar</button></div>
      </div>
    </div>
    <!-- buscar letra -->
    <div v-if="buscandoLetra" class="scrim center" @click.self="buscandoLetra = false">
      <div class="dialog letra-dlg">
        <template v-if="vendoLetra">
          <h3>{{ vendoLetra.titulo }}</h3>
          <p class="faint">{{ [vendoLetra.artista, vendoLetra.album].filter(Boolean).join(' · ') }}</p>
          <pre class="letra">{{ vendoLetra.letra }}</pre>
          <div class="actions">
            <button class="btn text" @click="vendoLetra = null">Voltar</button>
            <button class="btn" @click="usarLetra(vendoLetra)">Usar esta letra</button>
          </div>
        </template>
        <template v-else>
          <h3>Buscar letra</h3>
          <form class="linha" @submit.prevent="procurarLetra">
            <input v-model="termoLetra" class="grow" v-foco placeholder="Nome da música (e o artista, se souber)" />
            <button class="btn" :disabled="carregandoLetra"><span aria-hidden="true" class="ms">search</span>Buscar</button>
          </form>
          <Carregando v-if="carregandoLetra">Buscando letras…</Carregando>
          <p v-if="erroLetra" class="error">{{ erroLetra }}</p>
          <p v-if="!letras && !carregandoLetra" class="faint">
            As letras vêm do LRCLIB (lrclib.net), uma base aberta. Os acordes você põe depois.</p>
          <p v-else-if="letras && !letras.length" class="faint">Nada encontrado. Tente com o nome do artista.</p>
          <div v-if="letras?.length" class="resultados">
            <button v-for="(l, i) in letras" :key="i" class="opcao" @click="vendoLetra = l">
              <b>{{ l.titulo }}</b><span class="faint"> · {{ l.artista }} · {{ l.letra.split('\n')[0] }}</span></button>
          </div>
          <div class="actions"><button class="btn text" @click="buscandoLetra = false">Fechar</button></div>
        </template>
      </div>
    </div>
    <Prompt v-if="novoAcorde" titulo="Acorde" dica="Ex.: F#m7" ok="Usar" @fechar="novoAcorde = false" @ok="addExtra" />
    <Prompt v-if="editando" titulo="Editar acorde" ok="OK"
      :valor="secs[editando.si].lines[editando.li].chords[editando.ci]?.sym" @fechar="editando = null" @ok="salvarAcorde">
      <button type="button" class="btn danger del" @click="apagarAcorde"><span aria-hidden="true" class="ms">delete</span>Excluir</button>
    </Prompt>
    <Prompt v-if="renomear !== null" titulo="Nome da seção" ok="OK" :valor="secs[renomear]?.name"
      @fechar="renomear = null" @ok="nomeSecao" />
  </div>
</template>

<style scoped>
.wrap { max-width: 1200px; margin: 0 auto; padding: 0 16px 120px; display: flex; flex-direction: column; gap: 10px; }
.titulo { font-size: 20px; font-weight: 700; }
.linha { display: flex; gap: 8px; flex-wrap: wrap; align-items: flex-end; }
.grow { flex: 1; min-width: 200px; }
.erro-campo { margin: 0; font-size: 13.5px; }
input[aria-invalid='true'] { border-color: var(--danger); }
.mini { display: flex; flex-direction: column; font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: .6px; color: var(--dim); gap: 4px; }
.mini input { width: 84px; text-align: center; padding: 8px; }
.tap { padding: 9px 14px; }
.tags { align-items: center; }
.tag-in { width: 110px; padding: 7px 12px; }
.full { width: 100%; }
.lbl { font-size: 12px; margin: 8px 0 4px; }
.dica { margin: 4px 0 0; font-size: 13px; }
.split { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; min-height: 60vh; }
textarea { font-family: var(--mono); font-size: 14px; line-height: 1.45; min-height: 60vh; }
.previa { overflow: auto; max-height: 75vh; }
.modos { display: inline-flex; align-self: flex-start; gap: 4px; padding: 4px; background: var(--panel); border: 1px solid var(--border); border-radius: 11px; }
.seg { display: inline-flex; align-items: center; gap: 6px; height: 32px; border: 0; border-radius: 8px; background: transparent; padding: 0 14px; font-size: 13.5px; color: var(--muted); }
.seg:hover { color: var(--text); }
.seg.on { background: var(--chip); color: var(--text); box-shadow: inset 0 0 0 1px var(--border-2); }
.seg .ms { font-size: 18px; }

/* modo Acordes */
.medida { position: absolute; visibility: hidden; font-family: var(--mono); font-size: 16px; white-space: pre; }
.secao { padding: 6px 8px 8px; }
.sec-topo { display: flex; align-items: center; gap: 2px; }
.sec-nome {
  flex: 1; text-align: left; border: 0; background: transparent; color: var(--accent);
  font-size: 13px; font-weight: 800; letter-spacing: 1px; padding: 8px 4px;
}
.vl { padding: 2px 12px; border-radius: 8px; font-family: var(--mono); font-size: 16px; overflow-x: auto; }
.vl.sobre { background: color-mix(in srgb, var(--accent) 12%, transparent); }
.vl.armado { cursor: crosshair; }
.vl.armado .vletra { cursor: crosshair; }
.vl { position: relative; }
.tira { position: absolute; right: 4px; bottom: 0; width: 32px; height: 32px; }
.comeco { display: flex; flex-direction: column; gap: 12px; }
.colar { min-height: 38vh; }
.vac { position: relative; height: 22px; white-space: pre; }
.vch {
  position: absolute; top: 0; color: var(--chord); font-weight: 700; cursor: grab; line-height: 22px;
  border-radius: 4px; padding: 0 1px; margin-left: -1px;
}
.vch:hover { background: var(--chip); }
.vch, .pc { user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; }
.vch { touch-action: none; }
.vch.saindo { opacity: .35; }
/* a paleta rola de lado com o dedo; p/ cima, o acorde sai arrastado */
.pc { touch-action: pan-x; }
.mira {
  position: absolute; top: 0; width: 1ch; height: calc(100% + 1.25em); pointer-events: none;
  background: var(--accent-soft); border-left: 2px solid var(--accent);
}
.voando {
  position: fixed; z-index: 70; pointer-events: none; transform: translate(-50%, calc(-100% - 14px));
  padding: 4px 10px; border-radius: 8px; background: var(--accent); color: var(--on-accent);
  font: 700 16px var(--mono); box-shadow: var(--shadow);
}
/* dedo: linha de acordes mais alta e acorde com área de toque maior */
@media (pointer: coarse) {
  .vac { height: 32px; }
  .vch { line-height: 32px; }
  .vl:not(.armado) .vch::after { content: ''; position: absolute; inset: 0 -7px; }
}
.vletra {
  display: block; width: 100%; font-family: var(--mono); font-size: 16px; padding: 0; border: 0;
  border-radius: 0; background: transparent; line-height: 1.25; letter-spacing: 0;
}
.vletra:focus { border-bottom: 1px solid var(--accent); }
.pc.tom:not(.on) { border-color: var(--accent-ring); }
.opcao {
  all: unset; display: block; cursor: pointer; padding: 9px 10px; border-radius: 8px;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; box-sizing: border-box;
}
.opcao:hover { background: var(--chip); }
.letra-dlg { width: min(600px, 92vw); }
.resultados { max-height: 50vh; overflow: auto; margin: 6px 0; }
.letra { white-space: pre-wrap; font-family: inherit; line-height: 1.45; max-height: 52vh; overflow: auto; margin: 6px 0; }
.paleta {
  position: fixed; left: 0; right: 0; bottom: 0; z-index: 15; display: flex; align-items: center; gap: 8px;
  padding: 8px 12px; background: var(--panel); border-top: 1px solid var(--border);
}
.plbl { font-weight: 700; flex: none; }
.pchips { display: flex; gap: 6px; overflow-x: auto; flex: 1; padding-bottom: 2px; }
.pc { color: var(--chord); font-weight: 700; cursor: grab; }
.pc.on { color: #fff; }
.del { margin-top: 12px; }
/* celular: a barra estourava a largura e a tela inteira ficava torta (a seta já cancela) */
@media (max-width: 600px) { .cancelar { display: none; } }
@media (max-width: 760px) { .split { grid-template-columns: 1fr; } }
</style>
