// Pilha de telas, como no app (abrir música, repertório, histórico...).
// O "voltar" do navegador volta uma tela.
import { reactive, watch } from 'vue';
import { aplicarTema, MARCA, PADRAO_ANTIGO } from './tema';

export type Tela =
  | { nome: 'inicio' }
  | { nome: 'musica'; id: string; setlistId?: string }
  | { nome: 'editar'; id: string; nova?: boolean; acervo?: boolean }
  | { nome: 'minhas' }
  | { nome: 'obra'; obra: string; versaoId?: string }
  | { nome: 'repertorio'; id: string }
  | { nome: 'sugestoes' }
  | { nome: 'sugestao'; id: string }
  | { nome: 'versoes'; id: string; acervo?: boolean }
  | { nome: 'grupo' }
  | { nome: 'grupoDetalhe'; id: string }
  | { nome: 'grupoAdicionar'; id: string }
  | { nome: 'atividade' }
  | { nome: 'imprimir'; setlistId?: string; songId?: string }
  | { nome: 'config' }
  | { nome: 'aovivo' };

export const nav = reactive({ pilha: [{ nome: 'inicio' }] as Tela[] });

export const atual = () => nav.pilha[nav.pilha.length - 1];

export function abrir(t: Tela) {
  nav.pilha.push(t);
  history.pushState({ n: nav.pilha.length }, '');
  window.scrollTo(0, 0);
}

export function voltar() {
  if (nav.pilha.length > 1) history.back();
}

/** Telas do menu principal (no celular, com a barra embaixo). */
export const HUB = new Set<Tela['nome']>(['inicio', 'minhas', 'aovivo', 'sugestoes', 'atividade', 'grupo', 'config']);
/** Com a coluna de navegação no computador; tocar, editar e comparar usam a tela toda. */
export const COM_LADO = new Set<Tela['nome']>([...HUB, 'repertorio', 'grupoDetalhe', 'grupoAdicionar']);

/** Vai p/ uma tela do menu sem empilhar: "voltar" cai sempre no início. */
export function irPara(t: Tela) {
  const n = t.nome === 'inicio' ? 1 : 2;
  const chegar = () => { if (n === 2) trocar(t); window.scrollTo(0, 0); };
  if (nav.pilha.length < n) abrir(t);
  else if (nav.pilha.length === n) chegar();
  else {
    // este ouvinte entra depois do que corta a pilha, então roda depois dele
    window.addEventListener('popstate', chegar, { once: true });
    history.go(n - nav.pilha.length);
  }
}

/** Troca a tela de cima (ex.: próxima música do repertório). */
export function trocar(t: Tela) {
  nav.pilha[nav.pilha.length - 1] = t;
}

// tela com mudança não salva: devolve true p/ segurar o "voltar" (e pergunta)
let guarda: (() => boolean) | null = null;
export const segurarSaida = (f: (() => boolean) | null) => { guarda = f; };
window.addEventListener('beforeunload', (e) => { if (guarda?.()) e.preventDefault(); });

// recarregou a página: a pilha recomeça do início, o histórico também
history.replaceState({ n: 1 }, '');

window.addEventListener('popstate', (e) => {
  if (guarda?.()) { history.pushState({ n: nav.pilha.length }, ''); return; }
  const n = Number(e.state?.n) || 1;
  // pode voltar várias de uma vez (history.go, segurar o botão voltar)
  if (n < nav.pilha.length) nav.pilha.splice(n);
  // "avançar" do navegador: a tela já saiu da pilha, então fica onde está
  else if (n > nav.pilha.length) history.back();
});

// ---------- preferências deste navegador ----------

// antes do nome Arion as chaves eram "mymusic.*": copia uma vez p/ "arion.*"
try {
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i)!;
    if (!k.startsWith('mymusic.')) continue;
    const novo = 'arion.' + k.slice('mymusic.'.length);
    if (localStorage.getItem(novo) === null) localStorage.setItem(novo, localStorage.getItem(k)!);
  }
} catch { /* sem storage */ }

function ler<T>(k: string, padrao: T): T {
  try {
    const v = localStorage.getItem('arion.' + k);
    return v === null ? padrao : (JSON.parse(v) as T);
  } catch { return padrao; }
}

export const prefs = reactive({
  tema: ler<'dark' | 'light'>('tema', 'dark'),
  fonte: ler<number>('fonte', 1),
  soLetra: ler<boolean>('soLetra', false),
  aba: ler<'songs' | 'setlists'>('aba', 'songs'),
  /** cor do tema (ARGB, como no app) */
  // quem nunca escolheu cor estava no índigo padrão antigo: passa p/ a marca
  cor: ((c) => (c === PADRAO_ANTIGO ? MARCA : c))(ler<number>('cor', MARCA)),
  /** px/s da auto-rolagem quando a música não tem a sua */
  velocidade: ler<number>('velocidade', 28),
  /** quanto um toque no pedal rola (fração da tela) */
  passo: ler<number>('passo', 0.4),
  /** teclas do pedal (KeyboardEvent.code); vazio = padrão */
  pedal: ler<{ next: string[]; prev: string[] }>('pedal', { next: [], prev: [] }),
  /** nome deste navegador na sessão ao vivo */
  aparelho: ler<string>('aparelho', ''),
});

watch(prefs, (p) => {
  for (const [k, v] of Object.entries(p)) {
    try { localStorage.setItem('arion.' + k, JSON.stringify(v)); } catch { /* sem storage */ }
  }
  document.documentElement.dataset.theme = p.tema;
  aplicarTema(p.cor, p.tema);
}, { deep: true, immediate: true });
