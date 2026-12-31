// Grupo compartilhado no Firestore — mesmo modelo do app (lib/cloud/cloud_state.dart):
// quem cria é o dono, os outros sugerem, toda gravação vira uma versão.
import { reactive, computed, watch } from 'vue';
import {
  GoogleAuthProvider, onAuthStateChanged, signInWithCredential, signInWithPopup, signOut, updateProfile,
  type User,
} from 'firebase/auth';
import {
  arrayRemove, arrayUnion, collection, doc, getDoc, getDocs, limit, onSnapshot, orderBy, query,
  serverTimestamp, setDoc, updateDoc, where, writeBatch, type Timestamp, type Unsubscribe,
} from 'firebase/firestore';
import { auth, db, disponivel } from './firebase';
export { disponivel };
import type { Song, Setlist, RawSong, RawSetlist } from './types';
import { songFromRaw, songToRaw, setlistFromRaw, setlistToRaw } from './types';
import { podeEditar as pode, resumoMudancas } from './core';
import { uid } from './chordEngine';
import { acompanhar, emLote, semDesfazer, textoErro, type Msg, type Resultado } from './avisos';

export interface Grupo {
  id: string; nome: string; dono: string; membros: string[];
  /** a biblioteca pessoal, criada sozinha no 1º login */
  pessoal: boolean;
}

export interface Sugestao {
  id: string; songId: string; titulo: string; song: Song; base: number;
  por: string; porNome: string; nota: string; status: string; dono: string;
  decididoPor: string; decididoPorNome: string; motivo: string;
  em: Date | null; decididoEm: Date | null;
  /** sugestão p/ o acervo geral (não p/ o grupo) */
  acervo?: boolean;
}

export interface Versao {
  id: string; n: number; song: Song; por: string; porNome: string; acao: string;
  em: Date | null; resumo: string[];
}

const ts = (v: unknown): Date | null =>
  v && typeof (v as Timestamp).toDate === 'function' ? (v as Timestamp).toDate() : null;

const PREF = 'arion.grupo';
// cada aba lembra o grupo escolhido (preferência deste navegador)
function lerPref(): string { try { return localStorage.getItem(PREF) ?? ''; } catch { return ''; } }
function gravarPref(id: string) { try { localStorage.setItem(PREF, id); } catch { /* sem storage */ } }

export const cloud = reactive({
  disponivel,
  user: null as { email: string; nome: string } | null,
  grupos: [] as Grupo[],
  grupo: null as Grupo | null,
  songs: [] as Song[],
  setlists: [] as Setlist[],
  confianca: {} as Record<string, string[]>,
  nomes: {} as Record<string, string>,
  sugestoes: [] as Sugestao[],
  carregou: false,
  carregouSets: false,
  erro: null as string | null,
  /** pode usar a nuvem? null = ainda conferindo (ou sem internet na 1ª vez) */
  liberado: null as boolean | null,
  /** quem não foi liberado: null = conferindo, false = não pediu, true = pediu */
  pedi: null as boolean | null,
  /** dono do app: pedidos de acesso esperando */
  pedidos: [] as PedidoAcesso[],
});

export interface PedidoAcesso { email: string; nome: string }

export const ativa = computed(() => !!cloud.user && !!cloud.grupo);
export const eu = computed(() => cloud.user?.email ?? '');
export const souDonoDoGrupo = computed(() => !!cloud.grupo && cloud.grupo.dono === eu.value);

export function nomeDe(email: string): string {
  if (!email) return '';
  if (email === eu.value) return cloud.user?.nome ?? email;
  return cloud.nomes[email] || email.split('@')[0];
}

const naNuvem = { songs: new Set<string>(), sets: new Set<string>() };
/** repertórios gravados aqui que o Firestore ainda não devolveu */
const recentes = new Map<string, Setlist>();
const ultima = new Map<string, Song>(); // última versão vinda da nuvem (p/ resumo da mudança)
let subs: Unsubscribe[] = [];
let subGrupos: Unsubscribe | null = null;

function falhou(e: unknown) {
  const code = (e as { code?: string }).code ?? '';
  // fechou a janela do Google: desistiu, não é erro
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') return;
  cloud.erro = code === 'auth/popup-blocked'
    ? 'O navegador bloqueou a janela do Google. Libere os pop-ups deste site e tente de novo.'
    : code === 'auth/network-request-failed' ? 'Sem internet para entrar. Confira a conexão e tente de novo.'
      : code === 'permission-denied' ? 'Sem permissão para abrir isto.' : textoErro(e);
}

// ---------------- login ----------------

if (auth) {
  onAuthStateChanged(auth, async (u: User | null) => {
    cloud.user = u?.email
      ? { email: u.email.toLowerCase(), nome: u.displayName || u.email.split('@')[0] }
      : null;
    await conferirLiberacao(false);
    ouvirGrupos();
  });
}

// ---------------- liberação ----------------
// O login Google é aberto a qualquer conta, mas as regras do Firestore só
// deixam usar a nuvem quem está em liberados/{email} (senão qualquer um
// gastaria a cota do projeto). Convidar p/ um grupo libera a pessoa.

/** dono do app: liberado sem precisar de ninguém (igual a admin() nas regras) */
const ADMINS = new Set(['mviniciusdospassos@gmail.com']);

/** "Já me adicionaram": confere de novo sem sair e entrar. */
export async function conferirLiberacao(reabrir = true) {
  cloud.liberado = null;
  const e = cloud.user?.email;
  if (!e || !db) return;
  if (ADMINS.has(e)) cloud.liberado = true;
  else {
    try { cloud.liberado = (await getDoc(doc(db, 'liberados', e))).exists(); }
    catch { cloud.liberado = null; }
  }
  ouvirAcesso();
  if (reabrir) ouvirGrupos();
}

// ---------------- pedido de acesso ----------------
// Quem não foi liberado pede com um toque (pedidos/{email}); o dono do app vê
// a lista e libera. Liberado, a tela de quem pediu abre sozinha.

export const souAdmin = computed(() => ADMINS.has(eu.value));
let subLiberacao: Unsubscribe | null = null, subPedidos: Unsubscribe | null = null;

function ouvirAcesso() {
  subLiberacao?.(); subLiberacao = null;
  subPedidos?.(); subPedidos = null;
  cloud.pedidos = [];
  const e = eu.value;
  if (!db || !e) return;
  if (cloud.liberado === false) {
    cloud.pedi = null;
    getDoc(doc(db, 'pedidos', e)).then((d) => { cloud.pedi = d.exists(); }, () => {});
    subLiberacao = onSnapshot(doc(db, 'liberados', e), (d) => { if (d.exists()) conferirLiberacao(); }, () => {});
  }
  // liberado (pelo pedido ou por convite): o pedido que sobrou sai da lista
  if (cloud.liberado === true && !souAdmin.value) {
    const ref = doc(db, 'pedidos', e);
    getDoc(ref).then((d) => {
      if (d.exists()) { const b = writeBatch(db!); b.delete(ref); b.commit().catch(() => {}); }
    }, () => {});
  }
  if (souAdmin.value) {
    subPedidos = onSnapshot(query(collection(db, 'pedidos'), orderBy('em')), (q) => {
      cloud.pedidos = q.docs.map((d) => ({ email: d.id, nome: String(d.data().nome ?? '') }));
    }, () => {});
  }
}

export async function pedirAcesso() {
  if (!db || !cloud.user) return;
  const r = await acompanhar(
    setDoc(doc(db, 'pedidos', eu.value), { em: serverTimestamp(), nome: cloud.user.nome.slice(0, 80) }),
    { fazendo: 'Enviando o pedido…', feito: 'Pedido enviado' });
  if (r === 'ok') cloud.pedi = true;
}

/** Libera quem pediu (como convidar, mas sem grupo: a pessoa ganha a
 *  biblioteca pessoal e você a convida p/ um grupo quando quiser). */
export async function liberarPedido(p: PedidoAcesso) {
  if (!db) return;
  const b = writeBatch(db);
  b.set(doc(db, 'liberados', p.email), { por: eu.value, em: serverTimestamp() });
  b.delete(doc(db, 'pedidos', p.email));
  await acompanhar(b.commit(), { fazendo: 'Liberando…', feito: `${p.nome || p.email} já pode usar o Arion` });
}

export async function recusarPedido(p: PedidoAcesso) {
  if (!db) return;
  const b = writeBatch(db);
  b.delete(doc(db, 'pedidos', p.email));
  await acompanhar(b.commit(), { fazendo: 'Recusando…', feito: 'Pedido recusado' });
}

export async function entrar() {
  if (!auth) return;
  cloud.erro = null;
  try {
    const r = await signInWithPopup(auth, new GoogleAuthProvider());
    if (!r.user.displayName && r.user.email) {
      await updateProfile(r.user, { displayName: r.user.email.split('@')[0] });
    }
  } catch (e) { falhou(e); }
}

/** Só no emulador do Firebase: entra com qualquer e-mail (sem Google). */
export async function entrarTeste(email: string, nome: string) {
  if (!auth) return;
  const e = email.trim().toLowerCase();
  const cred = GoogleAuthProvider.credential(JSON.stringify({ sub: e, email: e, email_verified: true, name: nome }));
  const r = await signInWithCredential(auth, cred);
  if (!r.user.displayName) {
    await updateProfile(r.user, { displayName: nome });
    cloud.user = { email: e, nome };
  }
}

export async function sair() {
  if (!auth) return;
  pararGrupo();
  gravarPref('');
  await signOut(auth);
}

/** Pede a exclusão da conta e de tudo dela na nuvem: o dono do app roda
 *  firebase/excluir-contas.mjs (repo do app). Sai da conta. */
export async function pedirExclusao(): Promise<boolean> {
  if (!db || !cloud.user) return false;
  cloud.erro = null;
  try {
    await setDoc(doc(db, 'exclusoes', eu.value), { em: serverTimestamp(), nome: cloud.user.nome });
  } catch (e) { falhou(e); return false; }
  await sair();
  return true;
}

// ---------------- grupos ----------------

function ouvirGrupos() {
  subGrupos?.();
  subGrupos = null;
  if (!cloud.user || !db) { pararGrupo(); cloud.grupos = []; return; }
  subGrupos = onSnapshot(
    query(collection(db, 'grupos'), where('membros', 'array-contains', eu.value)),
    // sem isto, a confirmação do servidor de uma mudança feita aqui (convidar,
    // renomear) não chegava: o aviso com gravação pendente é ignorado abaixo
    { includeMetadataChanges: true },
    (q) => {
      // grupo recém-criado ainda não confirmado: abrir já daria "sem permissão"
      if (q.metadata.hasPendingWrites) return;
      // sem a minha biblioteca pessoal (confirmado pelo servidor): cria. Quem
      // entrou por convite também ganha a sua (antes só tinha o grupo).
      const temMinha = q.docs.some((d) => {
        const j = d.data();
        return j.dono === eu.value && !j.apagado &&
          (j.pessoal === true || (j.pessoal == null && String(j.nome ?? '').startsWith('Biblioteca de ')));
      });
      if (!temMinha && !q.metadata.fromCache && !criando && cloud.liberado === true) {
        criando = true;
        criarGrupo(`Biblioteca de ${cloud.user!.nome}`, true).finally(() => { criando = false; });
        if (!q.docs.length) return;
      }
      cloud.grupos = q.docs
        .filter((d) => !d.data().apagado) // apagado pelo dono (as regras não deixam apagar o doc)
        .map((d) => {
          const j = d.data();
          const nome: string = j.nome ?? '';
          return {
            id: d.id, nome, dono: j.dono ?? '', membros: j.membros ?? [],
            // grupos antigos não têm o campo: a pessoal era "Biblioteca de <nome>"
            pessoal: j.pessoal === true || (j.pessoal == null && nome.startsWith('Biblioteca de ')),
          };
        })
        // a minha pessoal primeiro, depois por nome
        .sort((a, b) => Number(ehMinha(b)) - Number(ehMinha(a)) || a.nome.localeCompare(b.nome));
      const atual = cloud.grupo && cloud.grupos.find((g) => g.id === cloud.grupo!.id);
      if (cloud.grupo && !atual) pararGrupo(); // tiraram do grupo
      else if (atual) cloud.grupo = atual;
      else {
        const salvo = cloud.grupos.find((g) => g.id === lerPref());
        // nada escolhido neste navegador: abre a minha biblioteca
        const g = salvo ?? cloud.grupos.find(ehMinha) ?? (cloud.grupos.length === 1 ? cloud.grupos[0] : null);
        if (g) abrirGrupo(g);
      }
    },
    falhou,
  );
}

let criando = false;

export const ehMinha = (g: Grupo) => g.pessoal && g.dono === eu.value;
export const nomeDoGrupo = (g: Grupo) => (ehMinha(g) ? 'Minha biblioteca' : g.nome);

export async function criarGrupo(nome: string, pessoal = false) {
  if (!db || !cloud.user) return;
  const ref = doc(collection(db, 'grupos'));
  // espera o servidor: ler o grupo antes dele existir lá dá "permission denied"
  const cria = (async () => {
    await setDoc(ref, { nome, dono: eu.value, membros: [eu.value], pessoal, criadoEm: serverTimestamp() });
  })();
  const r = await acompanhar(cria, pessoal ? null : { fazendo: 'Criando o grupo…', feito: `Grupo “${nome}” criado` });
  if (r !== 'ok') return;
  // já tem um em uso: o novo só aparece na lista
  if (!cloud.grupo) abrirGrupo({ id: ref.id, nome, dono: eu.value, membros: [eu.value], pessoal });
}

export function escolherGrupo(g: Grupo) {
  if (cloud.grupo?.id === g.id) return;
  pararGrupo();
  abrirGrupo(g);
}

const col = (nome: string) => collection(db!, 'grupos', cloud.grupo!.id, nome);
const refDe = (g: Grupo) => doc(db!, 'grupos', g.id);
const colDe = (g: Grupo, nome: string) => collection(db!, 'grupos', g.id, nome);

export function renomearGrupo(g: Grupo, nome: string) {
  const n = nome.trim();
  if (!n || g.dono !== eu.value) return;
  acompanhar(updateDoc(refDe(g), { nome: n }), { fazendo: 'Renomeando…', feito: 'Nome do grupo mudado' });
}

/** Só o dono; a biblioteca pessoal não se apaga. */
export function apagarGrupo(g: Grupo) {
  if (g.dono !== eu.value || g.pessoal) return;
  if (cloud.grupo?.id === g.id) {
    const minha = cloud.grupos.find(ehMinha);
    if (minha) escolherGrupo(minha);
  }
  acompanhar(updateDoc(refDe(g), { apagado: true }), {
    fazendo: 'Apagando o grupo…', feito: `Grupo “${g.nome}” apagado`,
    desfazer: () => acompanhar(updateDoc(refDe(g), { apagado: false }),
      { fazendo: 'Trazendo de volta…', feito: `Grupo “${g.nome}” está de volta` }),
  });
}

export async function convidar(email: string, g: Grupo | null = cloud.grupo): Promise<Resultado | undefined> {
  const e = email.trim().toLowerCase();
  if (!g || !e || g.membros.includes(e)) return;
  // convidar libera a pessoa p/ usar a nuvem (ver "liberação")
  return acompanhar(Promise.all([
    setDoc(doc(db!, 'liberados', e), { por: eu.value, em: serverTimestamp() }),
    updateDoc(refDe(g), { membros: arrayUnion(e) }),
  ]), { fazendo: `Adicionando ${e}…`, feito: `${e} está no grupo` });
}

export async function remover(email: string, g: Grupo | null = cloud.grupo) {
  if (!g || email === g.dono) return;
  await acompanhar(updateDoc(refDe(g), { membros: arrayRemove(email) }),
    { fazendo: 'Tirando do grupo…', feito: `${nomeDe(email)} saiu do grupo` });
}

export async function setConfianca(emails: string[], g: Grupo | null = cloud.grupo) {
  if (!cloud.user || !db) return;
  // vale p/ o acervo geral e p/ o grupo
  const l = [setDoc(doc(db, 'confianca', eu.value), { editores: emails })];
  if (g) l.push(setDoc(doc(colDe(g, 'confianca'), eu.value), { editores: emails }));
  await acompanhar(Promise.all(l), SALVO);
}

const SALVO: Msg = { fazendo: 'Salvando…', feito: 'Quem pode editar foi atualizado' };

// ---------------- músicas de um grupo (em uso ou não) ----------------

const porTitulo = (a: Song, b: Song) => a.title.localeCompare(b.title, 'pt');

export function ouvirMusicasDe(g: Grupo, cb: (l: Song[]) => void): Unsubscribe {
  return onSnapshot(colDe(g, 'musicas'), (q) => cb(
    q.docs.filter((d) => !d.data().apagada).map((d) => songFromRaw(d.data() as RawSong)).sort(porTitulo),
  ), falhou);
}

export function ouvirRepertoriosDe(g: Grupo, cb: (l: Setlist[]) => void): Unsubscribe {
  return onSnapshot(colDe(g, 'repertorios'), (q) => cb(
    q.docs.filter((d) => !d.data().apagada).map((d) => setlistFromRaw(d.data() as RawSetlist))
      .sort((a, b) => a.name.localeCompare(b.name, 'pt')),
  ), falhou);
}

/** Quem eu deixei editar tudo meu neste grupo. */
export function ouvirConfiancaEm(g: Grupo, cb: (l: string[]) => void): Unsubscribe {
  return onSnapshot(doc(colDe(g, 'confianca'), eu.value), (d) => cb(d.data()?.editores ?? []), falhou);
}

/** Põe no grupo cópias destas músicas do acervo (quem põe é o dono da cópia).
 *  [ja] = de quais músicas do acervo o grupo já tem cópia. */
export async function adicionarAoGrupo(g: Grupo, doAcervo: Song[], ja: Set<string>): Promise<Resultado | undefined> {
  if (!db || !cloud.user) return;
  const b = writeBatch(db);
  let n = 0;
  for (const v of doAcervo) {
    if (ja.has(v.id)) continue;
    n++;
    const c: Song = {
      ...JSON.parse(JSON.stringify(v)),
      id: uid(), dono: eu.value, donoNome: cloud.user.nome, editores: [], versao: 1,
      por: eu.value, porNome: cloud.user.nome, baseId: v.id, baseRev: v.versao,
      updatedAt: new Date().toISOString(),
    };
    const ref = doc(colDe(g, 'musicas'), c.id);
    b.set(ref, { ...songToRaw(c), apagada: false });
    b.set(doc(collection(ref, 'versoes')), {
      n: 1, song: songToRaw(c), por: eu.value, porNome: cloud.user.nome,
      em: serverTimestamp(), acao: 'criou', resumo: [],
    });
    if (cloud.grupo?.id === g.id) naNuvem.songs.add(c.id);
  }
  return acompanhar(b.commit(), { fazendo: 'Adicionando ao grupo…', feito: `${n} música(s) no grupo` });
}

/** Tira a música do grupo (só quem é dono dela). */
export function tirarDoGrupo(g: Grupo, s: Song) {
  if (s.dono !== eu.value || !cloud.user) return;
  acompanhar(updateDoc(doc(colDe(g, 'musicas'), s.id), {
    apagada: true, apagadaPor: eu.value, apagadaPorNome: cloud.user.nome,
    updatedAt: new Date().toISOString(),
  }), {
    fazendo: 'Tirando do grupo…', feito: `“${s.title}” saiu do grupo`,
    desfazer: () => acompanhar(updateDoc(doc(colDe(g, 'musicas'), s.id), viva()),
      { fazendo: 'Trazendo de volta…', feito: `“${s.title}” voltou para o grupo` }),
  });
}

/** Só campos de ligação (de qual versão do acervo veio), sem revisão nova. */
export function setCampos(s: Song, campos: Record<string, unknown>) {
  if (!ativa.value || !naNuvem.songs.has(s.id) || !podeEditarSong(s)) return;
  acompanhar(updateDoc(doc(col('musicas'), s.id), campos), null);
}

// leitura negada logo após criar/entrar no grupo (regras ainda não veem o
// membro): tenta de novo algumas vezes antes de mostrar erro, como o app
let tentativas = 0, retryT = 0;
function erroOuvinte(e: unknown) {
  const g = cloud.grupo;
  if ((e as { code?: string }).code === 'permission-denied' && g && tentativas < 4) {
    clearTimeout(retryT);
    retryT = window.setTimeout(() => { if (cloud.grupo?.id === g.id) abrirGrupo(g, true); }, 1000 * 2 ** tentativas++);
    return;
  }
  falhou(e);
}

function abrirGrupo(g: Grupo, retentativa = false) {
  if (!retentativa) tentativas = 0;
  if (cloud.grupo?.id === g.id && subs.length && !retentativa) { cloud.grupo = g; return; }
  subs.forEach((u) => u());
  subs = [];
  cloud.grupo = g;
  cloud.carregou = false;
  cloud.carregouSets = false;
  gravarPref(g.id);
  subs.push(onSnapshot(col('musicas'), (q) => {
    const vivos: Song[] = [];
    for (const d of q.docs) {
      naNuvem.songs.add(d.id);
      const j = d.data();
      if (j.apagada) continue;
      const s = songFromRaw(j as RawSong);
      if (!d.metadata.hasPendingWrites) ultima.set(d.id, JSON.parse(JSON.stringify(s)));
      vivos.push(s);
    }
    cloud.songs = vivos;
    cloud.carregou = true;
    tentativas = 0;
  }, erroOuvinte));
  subs.push(onSnapshot(col('repertorios'), (q) => {
    const vivos: Setlist[] = [];
    for (const d of q.docs) {
      naNuvem.sets.add(d.id);
      if (d.data().apagada) continue;
      const sl = setlistFromRaw(d.data() as RawSetlist), meu = recentes.get(d.id);
      // aviso atrasado de uma gravação anterior à última feita aqui
      if (meu && d.metadata.hasPendingWrites && sl.updatedAt < meu.updatedAt) { vivos.push(meu); continue; }
      recentes.delete(d.id);
      vivos.push(sl);
    }
    cloud.setlists = vivos;
    cloud.carregouSets = true;
  }, erroOuvinte));
  subs.push(onSnapshot(col('confianca'), (q) => {
    cloud.confianca = Object.fromEntries(q.docs.map((d) => [d.id, d.data().editores ?? []]));
  }, erroOuvinte));
  subs.push(onSnapshot(col('pessoas'), (q) => {
    cloud.nomes = Object.fromEntries(q.docs.map((d) => [d.id, d.data().nome ?? '']));
  }, erroOuvinte));
  // pendentes (p/ quem decide) + as minhas, de qualquer situação
  const pend = new Map<string, Sugestao>(), minhas = new Map<string, Sugestao>();
  const junta = () => {
    cloud.sugestoes = [...new Map([...minhas, ...pend]).values()]
      .sort((a, b) => (b.em?.getTime() ?? 0) - (a.em?.getTime() ?? 0));
  };
  const lerSug = (d: { id: string; data: () => Record<string, any> }): Sugestao => {
    const j = d.data();
    return {
      id: d.id, songId: j.songId ?? '', titulo: j.titulo ?? '',
      song: songFromRaw(j.song ?? { id: '', title: '' }), base: j.base ?? 0,
      por: j.por ?? '', porNome: j.porNome ?? '', nota: j.nota ?? '', status: j.status ?? 'pendente',
      dono: j.dono ?? '', decididoPor: j.decididoPor ?? '', decididoPorNome: j.decididoPorNome ?? '',
      motivo: j.motivo ?? '', em: ts(j.em), decididoEm: ts(j.decididoEm),
    };
  };
  subs.push(onSnapshot(query(col('sugestoes'), where('status', '==', 'pendente')), (q) => {
    pend.clear(); q.docs.forEach((d) => pend.set(d.id, lerSug(d))); junta();
  }, erroOuvinte));
  subs.push(onSnapshot(query(col('sugestoes'), where('por', '==', eu.value)), (q) => {
    minhas.clear(); q.docs.forEach((d) => minhas.set(d.id, lerSug(d))); junta();
  }, erroOuvinte));
  setDoc(doc(col('pessoas'), eu.value), { nome: cloud.user!.nome, visto: serverTimestamp() })
    .catch(falhou);
}

function pararGrupo() {
  semDesfazer();
  subs.forEach((u) => u());
  subs = [];
  cloud.grupo = null;
  cloud.songs = [];
  cloud.setlists = [];
  cloud.sugestoes = [];
  cloud.confianca = {};
  naNuvem.songs.clear();
  naNuvem.sets.clear();
  recentes.clear();
  ultima.clear();
  cloud.carregou = false;
  cloud.carregouSets = false;
}

// ---------------- permissões ----------------

export const podeEditarSong = (s: Song) =>
  !ativa.value || pode(eu.value, s.dono, s.editores, cloud.confianca);
export const podeEditarSetlist = (sl: Setlist) =>
  !ativa.value || pode(eu.value, sl.dono, sl.editores, cloud.confianca);
export const souDono = (dono: string) => !ativa.value || !dono || dono === eu.value;

export async function setEditoresSong(s: Song, emails: string[]) {
  if (!souDono(s.dono)) return;
  acompanhar(updateDoc(doc(col('musicas'), s.id), { editores: emails }), SALVO);
}

export async function setEditoresSetlist(sl: Setlist, emails: string[]) {
  if (!souDono(sl.dono)) return;
  acompanhar(updateDoc(doc(col('repertorios'), sl.id), { editores: emails }), SALVO);
}

// ---------------- gravar ----------------

/** Grava a música + um retrato no histórico, no mesmo lote.
 *  false = não gravou (sem biblioteca aberta ou sem permissão).
 *  [msg]: aviso na tela; null = calado (só avisa se falhar). */
export function putSong(s: Song, acao?: string, msg?: Msg): boolean {
  if (!ativa.value || !podeEditarSong(s)) return false;
  const nova = !naNuvem.songs.has(s.id);
  const antes = ultima.get(s.id);
  const out: Song = {
    ...s,
    dono: s.dono || eu.value,
    donoNome: s.dono ? s.donoNome : cloud.user!.nome,
    versao: (antes?.versao ?? s.versao) + 1,
    por: eu.value,
    porNome: cloud.user!.nome,
    updatedAt: new Date().toISOString(),
  };
  const ref = doc(col('musicas'), s.id);
  const b = writeBatch(db!);
  b.set(ref, { ...songToRaw(out), apagada: false });
  b.set(doc(collection(ref, 'versoes')), {
    n: out.versao, song: songToRaw(out), por: eu.value, porNome: cloud.user!.nome,
    em: serverTimestamp(), acao: acao ?? (nova ? 'criou' : 'editou'),
    resumo: antes ? resumoMudancas(antes, out) : [],
  });
  naNuvem.songs.add(s.id);
  acompanhar(b.commit(), msg === undefined ? { fazendo: `Salvando “${s.title}”…`, feito: `“${s.title}” foi salva` } : msg);
  return true;
}

export function deleteSong(id: string) {
  acompanhar(updateDoc(doc(col('musicas'), id), {
    apagada: true, apagadaPor: eu.value, apagadaPorNome: cloud.user!.nome,
    updatedAt: new Date().toISOString(),
  }), { fazendo: 'Excluindo…', feito: 'Música excluída' });
}

/** Sem [msg] é calado: ordem e tom mudam a cada toque e já aparecem na tela. */
export function putSetlist(sl: Setlist, msg: Msg = null) {
  if (!ativa.value || !podeEditarSetlist(sl)) return;
  const out: Setlist = {
    ...sl,
    dono: sl.dono || eu.value,
    donoNome: sl.dono ? sl.donoNome : cloud.user!.nome,
    por: eu.value,
    porNome: cloud.user!.nome,
    updatedAt: new Date().toISOString(),
  };
  naNuvem.sets.add(sl.id);
  // já vale aqui: tocar rápido em duas músicas partia da lista velha e a
  // primeira sumia do repertório
  recentes.set(sl.id, out);
  const i = cloud.setlists.findIndex((x) => x.id === sl.id);
  if (i >= 0) cloud.setlists[i] = out;
  acompanhar(setDoc(doc(col('repertorios'), sl.id), { ...setlistToRaw(out), apagada: false }), msg);
}

const viva = () => ({ apagada: false, updatedAt: new Date().toISOString() });
/** Desfaz o excluir (o documento continua na nuvem, só marcado). */
export function restaurarSong(id: string) {
  acompanhar(updateDoc(doc(col('musicas'), id), viva()), { calado: 'Trazer a música de volta' });
}
export function restaurarSetlist(id: string, nome: string) {
  acompanhar(updateDoc(doc(col('repertorios'), id), viva()),
    { fazendo: 'Trazendo de volta…', feito: `“${nome}” está de volta` });
}

export function deleteSetlist(id: string, msg: Msg) {
  acompanhar(updateDoc(doc(col('repertorios'), id), {
    apagada: true, apagadaPor: eu.value, apagadaPorNome: cloud.user!.nome,
    updatedAt: new Date().toISOString(),
  }), msg);
}

/** Migração: manda p/ o grupo o que ainda não está nele (quem manda vira o dono). */
export function enviar(songs: Song[], setlists: Setlist[]): { songs: number; sets: number } {
  let ns = 0, nr = 0;
  for (const s of songs) if (!naNuvem.songs.has(s.id)) { putSong({ ...s, dono: '', donoNome: '', editores: [] }); ns++; }
  for (const sl of setlists) if (!naNuvem.sets.has(sl.id)) { putSetlist({ ...sl, dono: '', donoNome: '', editores: [] }); nr++; }
  return { songs: ns, sets: nr };
}

export const naoEstaoNoGrupo = (songs: Song[], setlists: Setlist[]) => ({
  songs: songs.filter((s) => !naNuvem.songs.has(s.id)).length,
  sets: setlists.filter((s) => !naNuvem.sets.has(s.id)).length,
});

// ---------------- sugestões ----------------

// ---- sugestões nos OUTROS grupos (não o em uso) ----
// Só a contagem das que esperam por mim (sou o dono da música): p/ decidir,
// abre o grupo. Antes elas ficavam invisíveis até trocar de grupo.
export const pendentesOutros = reactive<Record<string, number>>({});
const subsOutros: Record<string, Unsubscribe> = {};
function ouvirPendentesOutros() {
  const ids = new Set(cloud.grupos.filter((g) => g.id !== cloud.grupo?.id).map((g) => g.id));
  for (const id of Object.keys(subsOutros)) {
    if (ids.has(id) && eu.value) continue;
    subsOutros[id]();
    delete subsOutros[id];
    delete pendentesOutros[id];
  }
  if (!db || !eu.value) return;
  for (const g of cloud.grupos) {
    if (!ids.has(g.id) || subsOutros[g.id]) continue;
    subsOutros[g.id] = onSnapshot(
      query(colDe(g, 'sugestoes'), where('status', '==', 'pendente'), where('dono', '==', eu.value)),
      (q) => { pendentesOutros[g.id] = q.size; },
      () => { /* sem permissão (saiu do grupo): ignora */ },
    );
  }
}
watch(() => [cloud.grupos.map((g) => g.id).join(), cloud.grupo?.id, eu.value], ouvirPendentesOutros);
export const totalPendentesOutros = computed(() => Object.values(pendentesOutros).reduce((a, b) => a + b, 0));

export const paraDecidir = computed(() => cloud.sugestoes.filter((x) => {
  if (x.status !== 'pendente' || x.por === eu.value) return false;
  const s = cloud.songs.find((m) => m.id === x.songId);
  return !!s && podeEditarSong(s);
}));
export const minhas = computed(() => cloud.sugestoes.filter((x) => x.por === eu.value));

export async function sugerir(proposta: Song, nota = '') {
  const atual = cloud.songs.find((s) => s.id === proposta.id);
  return acompanhar(setDoc(doc(col('sugestoes')), {
    songId: proposta.id, titulo: proposta.title, song: songToRaw(proposta),
    base: atual?.versao ?? 0, dono: atual?.dono ?? '', por: eu.value, porNome: cloud.user!.nome,
    nota, em: serverTimestamp(), status: 'pendente',
  }), { fazendo: 'Enviando a sugestão…', feito: 'Sugestão enviada' });
}

export async function aceitar(x: Sugestao) {
  const atual = cloud.songs.find((s) => s.id === x.songId);
  if (!atual || !podeEditarSong(atual)) return;
  emLote({ fazendo: 'Aceitando…', feito: 'Sugestão aceita' }, () => {
    putSong({ ...x.song, dono: atual.dono, donoNome: atual.donoNome, editores: atual.editores, versao: atual.versao },
      `aceitou sugestão de ${x.porNome || x.por}`);
    decidir(x, 'aceita');
  });
}

export const recusar = (x: Sugestao, motivo = '') => decidir(x, 'recusada', motivo);

function decidir(x: Sugestao, status: string, motivo = '') {
  acompanhar(updateDoc(doc(col('sugestoes'), x.id), {
    status, decididoPor: eu.value, decididoPorNome: cloud.user!.nome,
    decididoEm: serverTimestamp(), motivo,
  }), { fazendo: 'Recusando…', feito: 'Sugestão recusada' });
}

export function cancelar(x: Sugestao) {
  acompanhar(updateDoc(doc(col('sugestoes'), x.id), { status: 'cancelada', decididoEm: serverTimestamp() }),
    { fazendo: 'Cancelando…', feito: 'Você desistiu da sugestão' });
}

// ---------------- versões ----------------

export async function versoes(songId: string): Promise<Versao[]> {
  if (!ativa.value) return [];
  const q = await getDocs(query(collection(doc(col('musicas'), songId), 'versoes'),
    orderBy('n', 'desc'), limit(100)));
  return q.docs.map((d) => {
    const j = d.data();
    return {
      id: d.id, n: j.n ?? 0, song: songFromRaw(j.song), por: j.por ?? '', porNome: j.porNome ?? '',
      acao: j.acao ?? '', em: ts(j.em), resumo: j.resumo ?? [],
    };
  });
}

/** Volta p/ uma versão antiga (vira uma versão nova; nada se perde). */
export function restaurar(atual: Song, v: Versao) {
  putSong({ ...v.song, dono: atual.dono, donoNome: atual.donoNome, editores: atual.editores, versao: atual.versao },
    `voltou para a versão ${v.n}`, { fazendo: 'Voltando a revisão…', feito: `A música voltou para a revisão ${v.n}` });
}
