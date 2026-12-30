'use strict';
{
// ?teste abre o mesmo app com outro banco de dados e produtos de exemplo.
const TESTE = new URLSearchParams(location.search).has('teste'), APP = TESTE ? 'fotos-de-produtos-teste' : 'fotos-de-produtos';
const $ = id => document.getElementById(id);
// Cria elementos sempre com texto puro (nunca HTML vindo dos dados).
const h = (tag, props = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) k in e ? e[k] = v : e.setAttribute(k, v);
  e.append(...kids.filter(k => k != null && k !== false));
  return e;
};
const X = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19"/></svg>';
const LAPIS = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20l1-5L16.5 3.5a2.1 2.1 0 0 1 3 0l1 1a2.1 2.1 0 0 1 0 3L9 19z"/><path d="M14 6l4 4"/></svg>';
const norm = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const limpa = s => String(s ?? '').replace(/\s+/g, ' ').trim();
const cmp = new Intl.Collator('pt-BR', {numeric: true, sensitivity: 'base'}).compare;
const novoId = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
const quantos = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
const nProd = n => quantos(n, 'produto', 'produtos');
const dataHora = iso => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleString('pt-BR', {dateStyle: 'short', timeStyle: 'short'}); };

let tAviso;
const avisar = t => {
  const a = $('aviso'); a.textContent = t;
  try { a.hidePopover(); } catch {}
  try { a.showPopover(); } catch {}
  clearTimeout(tAviso); tAviso = setTimeout(() => { try { a.hidePopover(); } catch {} }, 3500);
};

/* ---------- Banco de dados no aparelho ----------
   produtos: {id, categoria, modelo, nf, obs, criado, alterado, fotos: [idDaFoto], capa: ArrayBuffer}
   fotos:    idDaFoto -> ArrayBuffer (JPEG)
   meta:     'rascunho', 'copia'                                             */
let banco;
const abrirBanco = () => banco ||= new Promise((ok, no) => {
  const r = indexedDB.open(APP, 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('produtos', {keyPath: 'id'}); r.result.createObjectStore('fotos'); r.result.createObjectStore('meta'); };
  r.onsuccess = () => { r.result.onclose = r.result.onversionchange = () => { r.result.close(); banco = null; }; ok(r.result); };
  r.onerror = () => { banco = null; no(r.error); };
});
// fn recebe a transação e pode devolver um pedido; tudo grava junto ou nada grava.
const tx = async (lojas, modo, fn) => {
  const db = await abrirBanco();
  return new Promise((ok, no) => {
    const t = db.transaction(lojas, modo), q = fn(n => t.objectStore(n));
    t.oncomplete = () => ok(q?.result);
    t.onabort = t.onerror = () => no(t.error || q?.error);
  });
};
const lerFoto = id => tx('fotos', 'readonly', s => s('fotos').get(id));
const canal = window.BroadcastChannel ? new BroadcastChannel(APP) : null;
const mudou = () => { canal?.postMessage(1); if (!TESTE) Drive.agendar(); };
const motivo = e => /quota/i.test(e?.name + e?.message) ? 'O celular está sem espaço. Libere espaço e tente de novo.' : 'Não foi possível gravar no celular. Tente de novo.';

let produtos = [], pronto = false, copia = null;
let filtro = null, busca = '', limite = 120;   // filtro: null | 'nf' | 'c:<categoria normalizada>'
let rasc = null, salvando = false, aberto = null;

/* ---------- Tecla voltar ----------
   Cada passo vira uma entrada no histórico: {t: 'app', f: filtro, b: busca, n: limite, y: rolagem, d: janela aberta}.
   Embaixo de tudo fica {t: 'sair'}: chegar nela pela tecla voltar mostra a pergunta de fechar.          */
const JANELAS = ['ver', 'form', 'grupo', 'cop', 'cats'];
const inicio = () => ({t: 'app', f: null, b: '', n: 120, y: 0, d: null});
const igual = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const renomes = new Map();   // categoria renomeada: o passo antigo passa a apontar para o nome novo
function base() {
  if (history.state?.t === 'app') return;
  history.replaceState({t: 'sair'}, ''); history.pushState(inicio(), '');
}
// O navegador só respeita passos criados depois de um toque; por isso a base nasce no primeiro.
for (const ev of ['pointerup', 'click', 'keydown']) addEventListener(ev, () => { if ($('sair').hidden) base(); }, true);
function passo(muda) {
  base(); const a = history.state, n = {...a, d: null, ...muda};
  if (igual([a.f, a.b, a.d], [n.f, n.b, n.d])) return;
  history.replaceState({...a, y: scrollY, n: limite}, ''); history.pushState(n, '');
}
function aplicar(s) {
  const quer = s?.t === 'app' ? s.d : null;
  for (const j of JANELAS) if ($(j).open && j !== quer?.k) $(j).close();
  if (s?.t !== 'app') { perguntarSair(); return; }
  fecharPergunta();
  filtro = s.f; for (let i = 0; i < 20 && renomes.has(filtro) && !produtos.some(p => 'c:' + norm(p.categoria) === filtro); i++) filtro = renomes.get(filtro);
  busca = $('busca').value = s.b; limite = s.n; listar(); mostrarFiltro(); mostrarRascunho(); scrollTo(0, s.y);
  if (!quer || $(quer.k).open) return;
  if (quer.k === 'ver') ver(quer.id);
  else if (quer.k === 'form') { if (rasc) { abrirForm(); mostrarRascunho(); } }
  else if (quer.k === 'grupo') { if (!rasc && produtos.some(p => norm(p.categoria) === norm(quer.cat))) grupo(quer.cat, quer.mod ?? undefined); }
  else if (quer.k === 'cats') abrirCats();
  else abrirCopias();
}
function mostrarFiltro() { const f = $('filtros'), b = f.querySelector('[aria-pressed=true]'); if (b) f.scrollLeft = b.offsetLeft - f.offsetLeft - 40; }
history.scrollRestoration = 'manual';
addEventListener('popstate', e => aplicar(e.state));
// Janela fechada por botão ou pelo próprio celular: tira o passo dela do histórico.
for (const j of JANELAS) $(j).addEventListener('close', () => { if (history.state?.d?.k === j && !$(j).open) history.back(); });
const resto = () => [...document.body.children].filter(e => e.id !== 'sair' && e.id !== 'aviso' && e.tagName !== 'SCRIPT');
function perguntarSair() {
  $('sair-p').textContent = rasc ? 'O produto que você não terminou fica guardado como rascunho.' : 'Os produtos salvos continuam guardados.';
  filtro = null; busca = $('busca').value = ''; limite = 120; listar(); mostrarFiltro(); mostrarRascunho(); scrollTo(0, 0);
  $('sair').hidden = false; for (const e of resto()) e.inert = true; $('sair-nao').focus();
}
function fecharPergunta() { if ($('sair').hidden) return; $('sair').hidden = true; for (const e of resto()) e.inert = false; }
$('sair-nao').onclick = () => { fecharPergunta(); base(); };
$('sair-sim').onclick = () => {
  window.close(); history.back();
  // Alguns celulares não deixam um site fechar a si mesmo.
  setTimeout(() => { $('sair-p').textContent = 'Aperte voltar mais uma vez para fechar.'; }, 500);
};
addEventListener('keydown', e => { if (e.key === 'Escape' && !$('sair').hidden) $('sair-nao').click(); });

const ordenar = () => produtos.sort((a, b) => a.criado < b.criado ? 1 : -1);
async function carregar() {
  produtos = await tx('produtos', 'readonly', s => s('produtos').getAll()); ordenar(); pronto = true; listar();
  if (aberto) ver(aberto);
}

/* ---------- Fotos ---------- */
const urls = new Map();   // idDaFoto -> endereço temporário
const urlBuf = b => URL.createObjectURL(new Blob([b], {type: 'image/jpeg'}));
async function urlFoto(id) {
  if (!urls.has(id)) { const b = await lerFoto(id); if (!b) return ''; if (!urls.has(id)) urls.set(id, urlBuf(b)); }
  return urls.get(id);
}
const imgFoto = (id, alt) => { const im = h('img', {alt}); urlFoto(id).then(u => { if (u) im.src = u; }).catch(() => {}); return im; };
const soltarUrls = () => { if ($('form').open || $('ver').open) return; for (const u of urls.values()) URL.revokeObjectURL(u); urls.clear(); };
async function reduzir(arquivo, lado, qualidade) {
  const u = URL.createObjectURL(arquivo);
  try {
    const im = new Image(); im.src = u; await im.decode();
    const k = Math.min(1, lado / Math.max(im.naturalWidth, im.naturalHeight));
    const c = h('canvas', {width: Math.max(1, Math.round(im.naturalWidth * k)), height: Math.max(1, Math.round(im.naturalHeight * k))});
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.drawImage(im, 0, 0, c.width, c.height);
    const b = await new Promise(r => c.toBlob(r, 'image/jpeg', qualidade));
    c.width = c.height = 0;
    if (!b) throw new Error('foto');
    return await b.arrayBuffer();
  } finally { URL.revokeObjectURL(u); }
}
const fazerCapa = async id => { try { const b = id && await lerFoto(id); return b ? await reduzir(new Blob([b], {type: 'image/jpeg'}), 400, .78) : null; } catch { return null; } };

async function receber(input) {
  const arqs = [...input.files]; input.value = '';
  if (!arqs.length || salvando) return;
  if (!rasc) novo();
  if (!$('form').open) abrirForm();
  const alvo = rasc; let ruins = 0, erro = '';
  for (const a of arqs) {
    let b; try { b = await reduzir(a, 2000, .87); } catch { ruins++; continue; }
    if (rasc !== alvo) return;
    const id = novoId('f');
    alvo.fotos.push(id); alvo.novas.push(id); alvo.mexido = true;
    // Foto e rascunho gravam juntos: se o celular fechar o app, nada se perde.
    try { await tx(['fotos', 'meta'], 'readwrite', s => { s('fotos').put(b, id); s('meta').put(alvo, 'rascunho'); }); }
    catch (e) { alvo.fotos.splice(alvo.fotos.indexOf(id), 1); erro = motivo(e); break; }
    desenharFotos();
  }
  erroForm(erro || (ruins ? (ruins > 1 ? ruins + ' fotos não puderam ser abertas. Tente outras.' : 'Uma foto não pôde ser aberta. Tente outra.') : ''));
}
$('in-camera').onchange = e => receber(e.target);
$('in-galeria').onchange = e => receber(e.target);
for (const [b, i] of [['foto', 'in-camera'], ['mais-foto', 'in-camera'], ['galeria', 'in-galeria'], ['mais-galeria', 'in-galeria'], ['cop-abrir', 'in-copia']])
  $(b).onclick = () => $(i).click();

/* ---------- Formulário ---------- */
const CAMPOS = ['categoria', 'modelo', 'nf', 'obs'];
const novo = base => { rasc = {id: novoId('p'), novo: true, criado: '', categoria: '', modelo: '', nf: '', obs: '', fotos: [], novas: [], removidas: [], mexido: false, ...base}; };
let tGuarda;
const guardar = () => { clearTimeout(tGuarda); tGuarda = setTimeout(() => {
  tx('meta', 'readwrite', s => rasc?.mexido ? s('meta').put(rasc, 'rascunho') : s('meta').delete('rascunho')).catch(() => {}); }, 200); };
const mexeu = () => { rasc.mexido = true; erroForm(''); guardar(); };
const erroForm = t => { $('form-e').hidden = !t; $('form-e').textContent = t; };
function abrirForm() {
  passo({d: {k: 'form'}});
  $('form-t').textContent = rasc.novo ? 'Novo produto' : 'Editar produto';
  $('proximo').hidden = !rasc.novo;
  for (const c of CAMPOS) $(c).value = rasc[c];
  erroForm(''); desenharFotos(); sugestoes();
  if (!$('form').open) $('form').showModal();
  $('form-b').scrollTop = 0;
}
function desenharFotos() {
  $('fotos').replaceChildren(...rasc.fotos.map((id, i) => {
    const x = h('button', {type: 'button', ariaLabel: 'Remover foto ' + (i + 1),
      onclick: () => { if (salvando) return; rasc.fotos.splice(rasc.fotos.indexOf(id), 1); rasc.removidas.push(id); mexeu(); desenharFotos(); }});
    x.innerHTML = X;
    return h('div', {className: 'pic'}, imgFoto(id, 'Foto ' + (i + 1)), x);
  }));
}
const conta = lista => {
  const m = new Map();
  for (const v of lista) { const k = norm(v); if (!k) continue; const o = m.get(k) || {k, nome: v, n: 0}; o.n++; m.set(k, o); }
  return [...m.values()];
};
function opcoes(campo) {
  if (campo === 'categoria') return conta(produtos.map(p => p.categoria)).sort((a, b) => b.n - a.n);
  if (campo === 'modelo') { const c = norm($('categoria').value); return conta(produtos.filter(p => !c || norm(p.categoria) === c).map(p => p.modelo)); }
  return conta(produtos.map(p => p.nf)).slice(0, 5);   // notas mais recentes
}
function sugestoes() {
  for (const d of document.querySelectorAll('.sug')) {
    const campo = d.dataset.de, todas = opcoes(campo), v = norm($(campo).value);
    const vis = !v || todas.some(o => o.k === v) ? todas : todas.filter(o => o.k.includes(v));
    d.hidden = !vis.length;
    d.replaceChildren(...vis.slice(0, 15).map(o => h('button', {type: 'button', ariaPressed: String(o.k === v),
      onclick: () => { if (salvando) return; $(campo).value = rasc[campo] = o.nome; mexeu(); sugestoes(); }}, o.nome)));
  }
}
for (const c of CAMPOS) $(c).oninput = () => { rasc[c] = $(c).value; mexeu(); if (c !== 'obs') sugestoes(); };
$('form-x').onclick = () => $('form').close();
$('form').onclose = () => { if (rasc && !rasc.mexido && !salvando) rasc = null; mostrarRascunho(); soltarUrls(); };

function mostrarRascunho() {
  const tem = !!rasc && !$('form').open;
  $('rascunho').hidden = !tem; $('barra').hidden = tem;
  if (tem) $('rascunho-txt').textContent = (rasc.novo ? 'Produto ainda não salvo: ' : 'Edição ainda não salva: ')
    + (limpa(rasc.modelo) || limpa(rasc.categoria) || 'sem nome') + (rasc.fotos.length ? ` (${quantos(rasc.fotos.length, 'foto', 'fotos')})` : '');
}
$('continuar').onclick = () => { abrirForm(); mostrarRascunho(); };
let certeza = 0;
$('descartar').onclick = async () => {
  if (Date.now() - certeza > 4000) { certeza = Date.now(); $('descartar').textContent = 'Descartar mesmo?'; setTimeout(() => $('descartar').textContent = 'Descartar', 4000); return; }
  certeza = 0; $('descartar').textContent = 'Descartar'; clearTimeout(tGuarda);
  const r = rasc; rasc = null; mostrarRascunho();
  try { await tx(['fotos', 'meta'], 'readwrite', s => { for (const id of r.novas) s('fotos').delete(id); s('meta').delete('rascunho'); }); } catch {}
};
// Reaproveita a grafia já usada ("tenis" vira "Tênis"), sem contar o próprio produto.
const grafia = (v, campo, cat, fora) => { v = limpa(v); const o = produtos.find(p => p.id !== fora && norm(p[campo]) === norm(v) && (cat == null || norm(p.categoria) === norm(cat))); return v && o ? o[campo] : v; };

async function salvar(continua) {
  if (salvando) return;
  const r = rasc;
  if (!limpa(r.categoria)) { erroForm('Escreva ou escolha a categoria.'); $('categoria').focus(); return; }
  if (r.novo && !r.fotos.length) { erroForm('Tire ou escolha pelo menos uma foto.'); return; }
  salvando = true; erroForm(''); clearTimeout(tGuarda);
  for (const b of ['salvar', 'proximo', 'mais-foto', 'mais-galeria']) $(b).disabled = true;
  try {
    const categoria = grafia(r.categoria, 'categoria', null, r.id), agora = new Date().toISOString();
    const velho = produtos.find(q => q.id === r.id), capa = await fazerCapa(r.fotos[0]) || (velho?.fotos[0] === r.fotos[0] ? velho?.capa : null);
    const p = {noDrive: velho?.noDrive, id: r.id, categoria, modelo: grafia(r.modelo, 'modelo', categoria, r.id), nf: limpa(r.nf), obs: r.obs.trim(),
      fotos: [...r.fotos], capa, criado: r.criado || agora, alterado: agora};
    await tx(['produtos', 'fotos', 'meta'], 'readwrite', s => { s('produtos').put(p); for (const id of r.removidas) s('fotos').delete(id); s('meta').delete('rascunho'); });
    produtos = [p, ...produtos.filter(q => q.id !== p.id)]; ordenar(); mudou();
    navigator.storage?.persist?.().catch(() => {});   // pede ao navegador para não apagar os dados sozinho
    if (continua && $('form').open) { novo({categoria: p.categoria, modelo: p.modelo, nf: p.nf}); abrirForm(); avisar('Salvo. Categoria, modelo e nota foram mantidos.'); }
    else { rasc = null; $('form').close(); mostrarRascunho(); avisar('Produto salvo'); }
    listar();
  } catch (e) { erroForm(motivo(e)); if (!$('form').open) avisar(motivo(e)); }
  salvando = false;
  for (const b of ['salvar', 'proximo', 'mais-foto', 'mais-galeria']) $(b).disabled = false;
}
$('salvar').onclick = () => salvar(false);
$('proximo').onclick = () => salvar(true);

async function excluir(lista) {
  if (!TESTE) await Drive.excluir(lista.map(p => p.id));
  await tx(['produtos', 'fotos'], 'readwrite', s => { for (const p of lista) { s('produtos').delete(p.id); for (const f of p.fotos) s('fotos').delete(f); } });
  const ids = new Set(lista.map(p => p.id)); produtos = produtos.filter(p => !ids.has(p.id)); mudou(); listar();
}

/* ---------- Lista ---------- */
const filtrados = () => {
  const t = norm(busca).split(/\s+/).filter(Boolean);
  return produtos.filter(p => (!filtro || (filtro === 'nf' ? !p.nf : 'c:' + norm(p.categoria) === filtro))
    && (!t.length || (x => t.every(w => x.includes(w)))(norm([p.categoria, p.modelo, p.nf, p.obs].join(' ')))));
};
// Na chave de acesso (44 dígitos), o número da nota fica nas posições 26 a 34.
const numNota = v => /^\d{44}$/.test(v) ? String(+v.slice(25, 34)) : v;
const blocos = new Map();   // reaproveita os blocos para as fotos não piscarem
function bloco(p) {
  const v = blocos.get(p.id);
  if (v?.vale === p.alterado) return v.el;
  if (v?.url) URL.revokeObjectURL(v.url);
  const url = p.capa ? urlBuf(p.capa) : '';
  const pic = h('span', {className: 'pic'}, !url && 'Sem foto', url && h('img', {src: url, alt: '', loading: 'lazy', decoding: 'async'}), p.fotos.length > 1 && h('b', {}, String(p.fotos.length)));
  const el = h('button', {className: 'tile', onclick: () => ver(p.id), ariaLabel: `${p.modelo || p.categoria}, ${p.nf ? 'nota ' + p.nf : 'sem nota'}`},
    pic, h('strong', {className: p.nf ? '' : 'danger'}, p.nf ? 'NF ' + numNota(p.nf) : 'Sem nota'), p.obs && h('em', {}, p.obs));
  blocos.set(p.id, {vale: p.alterado, el, url}); return el;
}
const lapis = (nome, fn, texto) => { const b = h('button', {onclick: fn, ariaLabel: 'Editar ou excluir ' + nome, title: 'Editar ou excluir'}); b.innerHTML = LAPIS; if (texto) b.append(texto); return b; };
const VAZIO = `<svg viewBox="0 0 420 270" role="img" aria-label="Caixa de produto em um fundo de estúdio"><rect width="420" height="270" fill="#aaa5ff"/><path d="M70 0h280v150q0 62 50 120H20q50-58 50-120z" fill="#d9d6ff"/><path d="M70 150q0 62-50 120h380q-50-58-50-120-20 40-140 40T70 150z" fill="#c5c1ff"/><path d="M118 226l200 0 40 14-210 8z" fill="#8a84e0"/><path d="M130 104l92 20v112l-92-26z" fill="#5137b1"/><path d="M222 124l78-22v106l-78 28z" fill="#3a2585"/><path d="M130 104l80-20 90 18-78 22z" fill="#7b6cf6"/><path d="M166 95l88 19v24l-14 4v-24l-90-19z" fill="#fff" opacity=".85"/><path d="M144 150l50 12v38l-50-13z" fill="#fff"/><path d="M151 160v18m6-17v18m4-17v18m7-16v18m5-17v18m7-16v18m6-17v18" stroke="#1c1533" stroke-width="3"/></svg>`;
function listar() {
  if (!pronto) return;
  const nCat = conta(produtos.map(p => p.categoria)).sort((a, b) => cmp(a.nome, b.nome)), semNota = produtos.filter(p => !p.nf).length;
  if (filtro === 'nf' ? !semNota : filtro && !nCat.some(c => 'c:' + c.k === filtro)) filtro = null;
  const chip = (v, nome, n) => h('button', {ariaPressed: String(filtro === v), onclick: () => filtrar(v)}, nome, h('small', {}, String(n)));
  const rolagem = $('filtros').scrollLeft;
  $('filtros').hidden = $('ver-cats').hidden = !produtos.length;
  if ($('cats').open) desenharCats();
  $('filtros').replaceChildren(...[chip(null, 'Todos', produtos.length), semNota && chip('nf', 'Sem nota', semNota), ...nCat.map(c => chip('c:' + c.k, c.nome, c.n))].filter(Boolean));
  $('filtros').scrollLeft = rolagem;
  mostrarLembrete(); mostrarInstalar();
  const L = $('lista');
  if (!produtos.length) {
    const d = h('div', {className: 'empty'}); d.innerHTML = VAZIO;
    d.append(h('h2', {}, 'Nenhum produto ainda'), h('p', {}, 'Tire a primeira foto. Depois é só dizer a categoria, o modelo e a nota fiscal.'));
    if (!TESTE) d.append(h('button', {onclick: () => location.href = './?teste'}, 'Ver com produtos de exemplo'));
    L.replaceChildren(d); return;
  }
  const vis = filtrados();
  if (!vis.length) { L.replaceChildren(h('p', {className: 'note'}, 'Nada encontrado. Confira a busca ou toque em Todos.')); return; }
  vis.sort((a, b) => cmp(a.categoria, b.categoria) || !a.modelo - !b.modelo || cmp(a.modelo, b.modelo) || (a.criado < b.criado ? 1 : -1));
  const totais = new Map(); for (const p of vis) { const k = norm(p.categoria) + '|' + norm(p.modelo); totais.set(k, (totais.get(k) || 0) + 1); }
  const out = []; let cat, mod, grade;
  for (const p of vis.slice(0, limite)) {
    const c = norm(p.categoria), m = c + '|' + norm(p.modelo);
    if (c !== cat) { cat = c; out.push(h('div', {className: 'cab'}, h('h2', {}, p.categoria), lapis('categoria ' + p.categoria, () => grupo(p.categoria), 'Editar'))); }
    if (m !== mod) {
      mod = m; grade = h('div', {className: 'grid'});
      out.push(h('div', {className: 'cab m'}, h('h3', {}, p.modelo || 'Sem modelo', ' ', h('span', {}, String(totais.get(m)))), lapis('modelo ' + (p.modelo || 'sem nome'), () => grupo(p.categoria, p.modelo))), grade);
    }
    grade.append(bloco(p));
  }
  if (vis.length > limite) out.push(h('button', {className: 'more', onclick: () => { limite += 120; listar(); }}, `Mostrar mais (${vis.length - limite})`));
  L.replaceChildren(...out);
}
$('busca').oninput = e => {
  const antes = busca; busca = e.target.value; limite = 120; base();
  if (!antes && busca) passo({b: busca, n: 120}); else history.replaceState({...history.state, b: busca, n: 120}, '');   // a busca inteira conta como um passo
  listar();
};

/* ---------- Categorias em lista ---------- */
function filtrar(v) {
  if (filtro === v) return;
  passo({f: v, n: 120}); filtro = v; limite = 120; listar();
  scrollTo(0, Math.min(scrollY, document.querySelector('header').offsetHeight));
}
function desenharCats() {
  const semNota = produtos.filter(p => !p.nf).length, rol = $('cats-b').scrollTop;
  const linha = (v, nome, texto, foto, editar) => {
    const pic = h('span', {className: 'pic'}); foto ? pic.append(h('img', {src: foto, alt: ''})) : pic.innerHTML = $('ver-cats').querySelector('svg').outerHTML;
    const b = h('button', {className: 'ir', onclick: () => { $('cats').close(); if (filtro === v) return; filtrar(v); mostrarFiltro(); }}, pic, h('span', {}, h('strong', {}, nome), h('small', {}, texto)));
    if (filtro === v) b.setAttribute('aria-current', 'true');
    return h('div', {className: 'item'}, b, editar && h('div', {className: 'cab m'}, lapis('categoria ' + nome, editar)));
  };
  $('cats-b').replaceChildren(...[
    linha(null, 'Todos', nProd(produtos.length)), semNota && linha('nf', 'Sem nota', nProd(semNota) + ' para completar'),
    ...conta(produtos.map(p => p.categoria)).sort((a, b) => cmp(a.nome, b.nome)).map(c => {
      const ps = produtos.filter(p => norm(p.categoria) === c.k), capa = ps.find(p => p.capa); if (capa) bloco(capa);
      const nm = conta(ps.map(p => p.modelo)).length;
      return linha('c:' + c.k, c.nome, nProd(c.n) + (nm ? ', ' + quantos(nm, 'modelo', 'modelos') : ''), capa && blocos.get(capa.id).url, () => grupo(c.nome));
    })].filter(Boolean));
  $('cats-b').scrollTop = rol;
}
function abrirCats() { passo({d: {k: 'cats'}}); desenharCats(); if (!$('cats').open) $('cats').showModal(); }
$('ver-cats').onclick = abrirCats;
$('cats-x').onclick = () => $('cats').close();

/* ---------- Editar ou excluir categoria e modelo ---------- */
function grupo(cat, mod) {
  if (rasc) { avisar('Antes, continue ou descarte o produto que não foi salvo.'); scrollTo(0, 0); return; }
  const ehCat = mod === undefined, nome = ehCat ? cat : mod;
  const itens = produtos.filter(p => norm(p.categoria) === norm(cat) && (ehCat || norm(p.modelo) === norm(mod)));
  const outros = () => { const v = norm($('grupo-nome').value); return v && v !== norm(nome) ? produtos.filter(p => ehCat ? norm(p.categoria) === v : norm(p.categoria) === norm(cat) && norm(p.modelo) === v) : []; };
  $('grupo-t').textContent = ehCat ? 'Editar categoria' : 'Editar modelo';
  $('grupo-l').textContent = ehCat ? 'Nome da categoria' : 'Nome do modelo';
  $('grupo-nome').value = nome;
  const info = () => { const o = outros(); $('grupo-info').textContent = o.length ? `Já existe com ${nProd(o.length)}. Ao salvar, os dois serão juntados.` : `A mudança vale para ${nProd(itens.length)}.`; };
  $('grupo-nome').oninput = info; info();
  const mudar = async (campo, v) => {
    const agora = new Date().toISOString(), novos = itens.map(p => ({...p, [campo]: v, alterado: agora}));
    await tx('produtos', 'readwrite', s => { for (const p of novos) s('produtos').put(p); });
    const m = new Map(novos.map(p => [p.id, p])); produtos = produtos.map(p => m.get(p.id) || p); mudou();
    if (ehCat && norm(cat) !== norm(v)) { renomes.set('c:' + norm(cat), 'c:' + norm(v)); renomes.delete('c:' + norm(v)); if (filtro === 'c:' + norm(cat)) filtro = 'c:' + norm(v); }
    $('grupo').close(); listar();
  };
  const tentar = fn => async () => { try { await fn(); } catch (e) { avisar(motivo(e)); } };
  const pe = () => $('grupo-f').replaceChildren(h('button', {className: 'danger', onclick: perguntar}, 'Excluir'), h('button', {className: 'main', onclick: tentar(async () => {
    const v = outros()[0]?.[ehCat ? 'categoria' : 'modelo'] ?? limpa($('grupo-nome').value);
    if (!v) { $('grupo-info').textContent = 'Escreva um nome.'; $('grupo-nome').focus(); return; }
    await mudar(ehCat ? 'categoria' : 'modelo', v); avisar('Nome alterado');
  })}, 'Salvar'));
  const perguntar = () => $('grupo-f').replaceChildren(...[
    h('p', {}, `Excluir também apaga ${itens.length === 1 ? 'o produto' : 'os ' + itens.length + ' produtos'} e as fotos. Não dá para desfazer.`),
    h('button', {onclick: pe}, 'Cancelar'),
    !ehCat && mod && h('button', {onclick: tentar(async () => { await mudar('modelo', ''); avisar('Modelo removido. Os produtos continuam.'); })}, 'Tirar só o modelo'),
    h('button', {className: 'perigo', onclick: tentar(async () => { await excluir(itens); $('grupo').close(); avisar(nProd(itens.length) + (itens.length === 1 ? ' excluído' : ' excluídos')); })}, `Excluir ${nProd(itens.length)}`)].filter(Boolean));
  passo({d: {k: 'grupo', cat, mod: ehCat ? null : mod}});
  pe(); if (!$('grupo').open) $('grupo').showModal();
}
$('grupo-x').onclick = () => $('grupo').close();

/* ---------- Ver produto ---------- */
function ver(id) {
  const p = produtos.find(q => q.id === id);
  if (!p) { if ($('ver').open) $('ver').close(); return; }
  aberto = id; passo({d: {k: 'ver', id}});
  $('ver-t').textContent = p.modelo || p.categoria;
  const n = p.fotos.length;
  const fita = h('div', {className: 'show', tabIndex: 0, ariaLabel: 'Fotos'}, ...p.fotos.map((f, i) => imgFoto(f, `Foto ${i + 1} de ${n}`)));
  const cont = h('span', {}, `1 de ${n}`), atual = () => Math.round(fita.scrollLeft / (fita.clientWidth || 1));
  const ir = d => fita.scrollTo({left: (atual() + d) * fita.clientWidth, behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth'});
  fita.onscroll = () => cont.textContent = `${atual() + 1} de ${n}`;
  fita.onkeydown = e => { const d = {ArrowLeft: -1, ArrowRight: 1}[e.key]; if (d) { e.preventDefault(); ir(d); } };
  const copiar = h('button', {onclick: async () => { try { await navigator.clipboard.writeText(p.nf); avisar('Nota copiada'); } catch { avisar('Não deu para copiar. Segure o dedo no número.'); } }}, 'Copiar');
  $('ver-b').replaceChildren(...[n > 0 && fita,
    p.arquivado && h('p', {className: 'note'}, 'As fotos grandes deste produto estão no Google Drive.'),
    n > 1 && h('div', {className: 'nav'}, h('button', {onclick: () => ir(-1)}, 'Anterior'), cont, h('button', {onclick: () => ir(1)}, 'Próxima')),
    h('dl', {}, h('dt', {}, 'Categoria'), h('dd', {}, p.categoria), h('dt', {}, 'Modelo'), h('dd', {}, p.modelo || 'Não informado'),
      h('dt', {}, 'Nota fiscal'), p.nf ? h('dd', {}, p.nf, copiar) : h('dd', {className: 'danger'}, 'Sem nota'),
      h('dt', {}, 'Observação'), h('dd', {}, p.obs || 'Nenhuma'), h('dt', {}, 'Cadastrado em'), h('dd', {}, dataHora(p.criado) || 'Sem data'))].filter(Boolean));
  const pe = () => $('ver-f').replaceChildren(...[h('button', {className: 'danger', onclick: perguntar}, 'Excluir'),
    n > 0 && h('button', {onclick: async () => { const i = atual(), b = await lerFoto(p.fotos[i]); if (b) baixar(new Blob([b], {type: 'image/jpeg'}), nomeFoto(p, i).replaceAll('/', '-')); else avisar('Esta foto está no Google Drive.'); }}, 'Baixar foto'),
    h('button', {className: 'main', onclick: () => editar(p)}, 'Editar')].filter(Boolean));
  const perguntar = () => $('ver-f').replaceChildren(h('p', {}, 'Excluir este produto e as fotos? Não dá para desfazer.'), h('button', {onclick: pe}, 'Cancelar'),
    h('button', {className: 'perigo', onclick: async () => { try { await excluir([p]); $('ver').close(); avisar('Produto excluído'); } catch (e) { pe(); avisar(motivo(e)); } }}, 'Excluir de vez'));
  pe();
  if (!$('ver').open) $('ver').showModal();
}
$('ver-x').onclick = () => $('ver').close();
$('ver').onclose = () => { aberto = null; soltarUrls(); };
function editar(p) {
  $('ver').close();
  if (rasc?.id === p.id) { abrirForm(); return; }
  if (rasc) { avisar('Antes, continue ou descarte o produto que não foi salvo.'); scrollTo(0, 0); return; }
  novo({id: p.id, novo: false, criado: p.criado, categoria: p.categoria, modelo: p.modelo, nf: p.nf, obs: p.obs, fotos: [...p.fotos]}); abrirForm();
}

/* ---------- Cópias e planilha ---------- */
const nomeArq = (s, vazio) => norm(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || vazio;
const nomeFoto = (p, i) => `${nomeArq(p.categoria, 'sem-categoria')}/${nomeArq(p.modelo, 'sem-modelo')}/${p.nf ? 'nf' + nomeArq(p.nf, 'x') : 'sem-nota'}-${p.id.slice(-5)}-${i + 1}.jpg`;
const baixar = (blob, nome) => { const u = URL.createObjectURL(blob), a = h('a', {href: u, download: nome}); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000); };
const hoje = () => { const d = new Date(); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('-'); };
function planilha() {
  const cel = v => { v = String(v ?? ''); if (/^[=+\-@\t]/.test(v)) v = "'" + v; return '"' + v.replace(/"/g, '""') + '"'; };
  // Números longos (chave de 44 dígitos) viram texto para o Excel não arredondar.
  const nota = v => /^\d+$/.test(v) && (v.length > 11 || v[0] === '0') ? `"=""${v}"""` : cel(v);
  const l = [...produtos].sort((a, b) => cmp(a.categoria, b.categoria) || cmp(a.modelo, b.modelo));
  return '\ufeff' + ['Categoria;Modelo;Nota fiscal;Observação;Fotos;Cadastrado em', ...l.map(p => [cel(p.categoria), cel(p.modelo), nota(p.nf), cel(p.obs), p.fotos.length, cel(dataHora(p.criado))].join(';'))].join('\r\n');
}
let arquivo = null, ocupado = false;
function entregar(arq, texto) {
  arquivo = arq; $('cop-f').hidden = false; $('cop-pronto').textContent = texto;
  let da = false; try { da = !!navigator.canShare?.({files: [arq]}); } catch {}
  $('cop-enviar').hidden = !da; $('cop-salvar').className = da ? '' : 'main';
}
const feito = async () => { if (!arquivo?.name.endsWith('.zip')) return; copia = {quando: new Date().toISOString()}; textoCopia(); mostrarLembrete(); try { await tx('meta', 'readwrite', s => s('meta').put(copia, 'copia')); } catch {} };
$('cop-salvar').onclick = () => { baixar(arquivo, arquivo.name); feito(); avisar('Arquivo salvo em Downloads'); };
$('cop-enviar').onclick = async () => { try { await navigator.share({files: [arquivo]}); feito(); } catch (e) { if (e?.name !== 'AbortError') avisar('Não deu para enviar. Use Salvar no celular e mande o arquivo.'); } };
const textoCopia = () => $('cop-ultima').textContent = copia ? 'Última cópia: ' + dataHora(copia.quando) + '.' : 'Nenhuma cópia feita ainda.';
async function abrirCopias() {
  passo({d: {k: 'cop'}});
  if (!TESTE) Drive.pintar();
  arquivo = null; $('cop-f').hidden = true; textoCopia();
  $('cop-zip').disabled = $('cop-csv').disabled = !produtos.length;
  if (!$('cop').open) $('cop').showModal();
  try { const e = await navigator.storage.estimate(); $('cop-espaco').textContent = `Espaço usado: ${(e.usage / 1048576).toLocaleString('pt-BR', {maximumFractionDigits: 0})} MB, em ${nProd(produtos.length)}.`; } catch {}
}
$('copias').onclick = $('lembrete-sim').onclick = abrirCopias;
$('cop-x').onclick = () => $('cop').close();
$('cop').onclose = () => arquivo = null;
$('cop-csv').onclick = () => entregar(new File([planilha()], `produtos-${hoje()}.csv`, {type: 'text/csv'}), 'Planilha pronta.');
$('cop-zip').onclick = async () => {
  if (ocupado) return; ocupado = true; const b = $('cop-zip'); b.disabled = true;
  try {
    const z = Zip.criar(), lista = [...produtos], dados = [];
    for (const [i, p] of lista.entries()) {
      b.textContent = `Preparando ${i + 1} de ${lista.length}…`;
      const fotos = [];
      for (const [j, id] of p.fotos.entries()) { const f = await lerFoto(id); if (f) { const nome = 'fotos/' + nomeFoto(p, j); z.juntar(nome, f); fotos.push({id, arquivo: nome}); } }
      const {capa, noDrive, enviado, arquivado, ...resto} = p; dados.push({...resto, fotos});
    }
    z.juntar('produtos.csv', planilha()); z.juntar('dados.json', JSON.stringify({app: APP, versao: 1, produtos: dados}));
    const blob = z.fechar();
    entregar(new File([blob], `produtos-${hoje()}.zip`, {type: 'application/zip'}), `Cópia pronta: ${nProd(lista.length)}, ${(blob.size / 1048576).toLocaleString('pt-BR', {maximumFractionDigits: 1})} MB.`);
  } catch { avisar('Não foi possível preparar a cópia. Tente de novo.'); }
  ocupado = false; b.disabled = false; b.textContent = 'Preparar cópia com fotos';
};
$('in-copia').onchange = async e => {
  const arq = e.target.files[0]; e.target.value = ''; if (!arq || ocupado) return;
  if (rasc) { avisar('Antes, continue ou descarte o produto que não foi salvo.'); $('cop').close(); return; }
  ocupado = true; const b = $('cop-abrir'); b.disabled = true; let novos = 0, trocados = 0;
  try {
    const z = await Zip.ler(arq), j = await z.abrir('dados.json'); if (!j) throw new Error('formato');
    const d = JSON.parse(new TextDecoder().decode(j)); if (d.app !== APP || !Array.isArray(d.produtos)) throw new Error('formato');
    const t = (v, n) => typeof v === 'string' ? v.slice(0, n) : '';
    for (const [i, q] of d.produtos.entries()) {
      b.textContent = `Lendo ${i + 1} de ${d.produtos.length}…`;
      const id = t(q?.id, 60); if (!id) continue;
      const aqui = produtos.find(p => p.id === id); if (aqui && aqui.alterado >= t(q.alterado, 40)) continue;
      const fotos = [];
      for (const f of Array.isArray(q.fotos) ? q.fotos : []) { const buf = typeof f?.id === 'string' && await z.abrir(f.arquivo); if (buf) fotos.push([f.id, buf]); }
      let capa = null; if (fotos[0]) try { capa = await reduzir(new Blob([fotos[0][1]], {type: 'image/jpeg'}), 400, .78); } catch {}
      const p = {id, categoria: t(q.categoria, 80) || 'Sem categoria', modelo: t(q.modelo, 120), nf: t(q.nf, 60), obs: t(q.obs, 2000), criado: t(q.criado, 40), alterado: t(q.alterado, 40), fotos: fotos.map(f => f[0]), capa};
      await tx(['produtos', 'fotos'], 'readwrite', s => { s('produtos').put(p); for (const [k, v] of fotos) s('fotos').put(v, k); for (const k of aqui?.fotos || []) if (!p.fotos.includes(k)) s('fotos').delete(k); });
      aqui ? trocados++ : novos++;
    }
    avisar(novos + trocados ? `Recebidos: ${quantos(novos, 'novo', 'novos')} e ${quantos(trocados, 'atualizado', 'atualizados')}.` : 'Tudo desta cópia já estava aqui.');
  } catch (e) { avisar(/quota/i.test(e?.name) ? motivo(e) : 'Este arquivo não é uma cópia deste app, ou está incompleto.'); }
  await carregar().catch(() => {}); if (novos + trocados) mudou();
  ocupado = false; b.disabled = false; b.textContent = 'Abrir cópia'; if ($('cop').open) abrirCopias();
};
function mostrarLembrete() {
  const DIA = 864e5, ult = copia?.quando || '', pend = produtos.filter(p => p.alterado > ult);
  const base = ult || pend.reduce((m, p) => p.criado && p.criado < m ? p.criado : m, new Date().toISOString());
  const dias = Math.floor((Date.now() - new Date(base)) / DIA), mostra = !TESTE && !Drive.ligado && pend.length > 0 && (dias >= (ult ? 7 : 2) || pend.length >= 30);
  $('lembrete').hidden = !mostra;
  if (mostra) $('lembrete-txt').textContent = `${pend.length === 1 ? '1 produto está' : pend.length + ' produtos estão'} só neste celular, sem cópia de segurança.`;
}

/* ---------- Instalação e início ---------- */
let convite = null;
const instalado = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const iphone = /iPhone|iPad|iPod/.test(navigator.userAgent) || navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
function mostrarInstalar() {
  let nao = false; try { nao = !!localStorage.getItem('sem-instalar'); } catch {}
  // No iPhone, o app instalado tem dados separados do Safari: instale antes de cadastrar.
  const ios = iphone && !instalado && !produtos.length;
  $('instalar').hidden = TESTE || instalado || !(ios || convite && !nao);
  $('instalar-sim').hidden = $('instalar-nao').hidden = !convite;
  $('instalar-txt').textContent = ios ? 'Antes de começar: toque em Compartilhar e depois em Adicionar à Tela de Início. Use sempre por esse ícone, senão o iPhone pode apagar os produtos.' : 'Instale na tela inicial para abrir como um app, até sem internet.';
}
addEventListener('beforeinstallprompt', e => { e.preventDefault(); convite = e; mostrarInstalar(); });
addEventListener('appinstalled', () => { convite = null; mostrarInstalar(); });
$('instalar-sim').onclick = async () => { const c = convite; convite = null; await c?.prompt(); mostrarInstalar(); };
$('instalar-nao').onclick = () => { try { localStorage.setItem('sem-instalar', '1'); } catch {} convite = null; mostrarInstalar(); };
if (canal) canal.onmessage = () => carregar().catch(() => {});
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});

/* ---------- Modo de teste ---------- */
async function semear() {
  $('lista').replaceChildren(h('p', {className: 'note', id: 'semeando'}, 'Preparando os produtos de exemplo…'));
  if (!window.ExemplosProntos) await new Promise((ok, no) => document.head.append(h('script', {src: 'exemplos.js', onload: () => { window.ExemplosProntos = 1; ok(); }, onerror: no})));
  const feitas = new Map(), agora = Date.now(), n = Exemplos.lista.length;
  const foto = async d => { if (!feitas.has(d)) { const b = new Blob([Exemplos.svg(d)], {type: 'image/svg+xml'}); feitas.set(d, [await reduzir(b, 900, .87), await reduzir(b, 400, .8)]); } return feitas.get(d); };
  const itens = [], fotos = [];
  for (const [i, [categoria, modelo, nf, obs, ds]] of Exemplos.lista.entries()) {
    const ids = [], des = ds.split(' '); let capa;
    for (const [j, d] of des.entries()) { const [g, m] = await foto(d), id = `ex${i}-${j}`; ids.push(id); fotos.push([id, g]); capa ||= m; }
    itens.push({id: 'exemplo' + String(i).padStart(2, '0'), categoria, modelo, nf, obs, fotos: ids, capa, criado: new Date(agora - (n - i) * 47 * 6e4).toISOString(), alterado: new Date(agora).toISOString()});
  }
  await tx(['produtos', 'fotos', 'meta'], 'readwrite', s => {
    for (const l of ['produtos', 'fotos', 'meta']) s(l).clear();
    for (const p of itens) s('produtos').put(p); for (const [k, v] of fotos) s('fotos').put(v, k); s('meta').put(1, 'semeado');
  });
}
$('teste').hidden = !TESTE;
$('teste-sair').onclick = () => location.href = './';
$('teste-zerar').onclick = async () => {
  $('teste-zerar').disabled = true; clearTimeout(tGuarda);
  try { rasc = copia = filtro = null; busca = $('busca').value = ''; mostrarRascunho(); await semear(); for (const b of blocos.values()) URL.revokeObjectURL(b.url); blocos.clear(); await carregar(); mudou(); avisar('Exemplos recolocados'); }
  catch (e) { avisar(motivo(e)); await carregar().catch(() => {}); }
  $('teste-zerar').disabled = false;
};
// Quando sai versão nova, recarrega sozinho se ninguém estiver no meio de um cadastro.
if (navigator.serviceWorker?.controller) navigator.serviceWorker.addEventListener('controllerchange', () => { if (!rasc && !ocupado && !document.querySelector('dialog[open]')) location.reload(); }, {once: true});

(async () => {
  try {
    if (TESTE && !await tx('meta', 'readonly', s => s('meta').get('semeado'))) await semear();
    const r = await tx('meta', 'readonly', s => s('meta').get('rascunho'));
    copia = await tx('meta', 'readonly', s => s('meta').get('copia')) || null;
    if (r && !rasc) { rasc = r; mostrarRascunho(); }
    await carregar();
    if (!TESTE) await Drive.iniciar({tx, produtos: () => produtos, avisar, dataHora});
    $('drive').hidden = TESTE;
    if (history.state?.t === 'app') aplicar(history.state); else history.replaceState({t: 'sair'}, '');
  } catch {
    $('barra').hidden = true; $('recado').hidden = false;
    $('recado').textContent = 'Este navegador não deixou guardar dados. Saia da janela anônima ou abra o link no Chrome (Android) ou no Safari (iPhone).';
  }
})();
}
