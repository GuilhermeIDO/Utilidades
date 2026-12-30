// Recebe os produtos do app e guarda no seu Google Drive. Cole em script.google.com.
const SENHA = 'troque-esta-senha';   // <<< troque por uma senha sua, com 8 letras ou mais
const PASTA = 'Fotos de produtos';

function doPost(e) {
  const trava = LockService.getScriptLock();
  try {
    const d = JSON.parse(e.postData.contents);
    if (SENHA === 'troque-esta-senha' || SENHA.length < 8) return responder({erro: 'trocar'});
    if (d.senha !== SENHA) return responder({erro: 'senha'});
    trava.waitLock(30000);
    const b = base();
    if (d.acao === 'foto') guardarFoto(b, d);
    else if (d.acao === 'produto') guardarProduto(b, d.produto);
    else if (d.acao === 'excluir') excluirProduto(b, d.id);
    if (d.acao === 'excluir' || d.acao === 'produto') apagarVazias(b.pasta);
    return responder({ok: true, pasta: b.pasta.getUrl()});
  } catch (x) {
    return responder({erro: /quota|storage|espa/i.test(String(x)) ? 'cheio' : 'falha', detalhe: String(x)});
  } finally { trava.releaseLock(); }
}
const responder = o => ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);

// Cria na primeira vez a pasta e a planilha, e depois reaproveita.
function base() {
  const prop = PropertiesService.getScriptProperties();
  let pasta, plan;
  try { pasta = DriveApp.getFolderById(prop.getProperty('pasta')); if (pasta.isTrashed()) pasta = null; } catch (x) {}
  if (!pasta) { pasta = DriveApp.createFolder(PASTA); prop.setProperty('pasta', pasta.getId()); prop.deleteProperty('plan'); }
  try { plan = SpreadsheetApp.openById(prop.getProperty('plan')); } catch (x) {}
  if (!plan) {
    plan = SpreadsheetApp.create('Lista de produtos');
    DriveApp.getFileById(plan.getId()).moveTo(pasta);
    plan.getSheets()[0].setName('Produtos').appendRow(['Código', 'Categoria', 'Modelo', 'Nota fiscal', 'Observação', 'Fotos', 'Cadastrado em', 'Controle']);
    plan.insertSheet('Arquivos').appendRow(['Foto', 'Arquivo']);
    prop.setProperty('plan', plan.getId());
  }
  return {pasta: pasta, produtos: plan.getSheetByName('Produtos'), arquivos: plan.getSheetByName('Arquivos')};
}
function linhaDe(aba, chave) {
  const c = aba.getRange('A:A').createTextFinder(String(chave)).matchEntireCell(true).findNext();
  return c ? c.getRow() : 0;
}
function subpasta(pai, nome) {
  const it = pai.getFoldersByName(nome);
  while (it.hasNext()) { const p = it.next(); if (!p.isTrashed()) return p; }
  return pai.createFolder(nome);
}
const temAlgo = it => { while (it.hasNext()) if (!it.next().isTrashed()) return true; return false; };
const vazia = p => !temAlgo(p.getFiles()) && !temAlgo(p.getFolders());
// Manda para a lixeira as pastas de modelo e de categoria que ficaram sem nada.
function apagarVazias(raiz) {
  const cats = raiz.getFolders();
  while (cats.hasNext()) {
    const cat = cats.next();
    if (cat.isTrashed() || cat.getName() === 'Recebidas') continue;
    const modelos = cat.getFolders();
    while (modelos.hasNext()) { const m = modelos.next(); if (!m.isTrashed() && vazia(m)) m.setTrashed(true); }
    if (vazia(cat)) cat.setTrashed(true);
  }
}
const limpo = (s, vazio) => String(s || '').replace(/[\/\\]/g, '-').trim().slice(0, 100) || vazio;
const texto = s => { s = String(s || ''); return /^[=+\-@]/.test(s) ? "'" + s : s; };

function guardarFoto(b, d) {
  if (linhaDe(b.arquivos, d.id)) return;
  const blob = Utilities.newBlob(Utilities.base64Decode(d.dados), 'image/jpeg', d.id + '.jpg');
  const arq = subpasta(b.pasta, 'Recebidas').createFile(blob);
  b.arquivos.appendRow([d.id, arq.getId()]);
}
function apagarFoto(b, id) {
  const n = linhaDe(b.arquivos, id);
  if (!n) return;
  try { DriveApp.getFileById(b.arquivos.getRange(n, 2).getValue()).setTrashed(true); } catch (x) {}
  b.arquivos.deleteRow(n);
}
function guardarProduto(b, p) {
  const n = linhaDe(b.produtos, p.id);
  const antes = n ? String(b.produtos.getRange(n, 8).getValue()).split(' ').filter(String) : [];
  const pasta = subpasta(subpasta(b.pasta, limpo(p.categoria, 'Sem categoria')), limpo(p.modelo, 'Sem modelo'));
  p.fotos.forEach((id, i) => {
    const f = linhaDe(b.arquivos, id);
    if (!f) return;
    try {
      const arq = DriveApp.getFileById(b.arquivos.getRange(f, 2).getValue());
      arq.moveTo(pasta);
      arq.setName((p.nf ? 'NF ' + limpo(p.nf, '') : 'sem nota') + ' - ' + p.id.slice(-5) + ' - ' + (i + 1) + '.jpg');
    } catch (x) {}
  });
  antes.filter(id => p.fotos.indexOf(id) < 0).forEach(id => apagarFoto(b, id));
  const linha = [p.id, texto(p.categoria), texto(p.modelo), texto(p.nf), texto(p.obs), p.fotos.length, p.quando, p.fotos.join(' ')];
  const alvo = n || b.produtos.getLastRow() + 1;
  b.produtos.getRange(alvo, 1, 1, linha.length).setNumberFormat('@').setValues([linha]);
}
function excluirProduto(b, id) {
  const n = linhaDe(b.produtos, id);
  if (!n) return;
  String(b.produtos.getRange(n, 8).getValue()).split(' ').filter(String).forEach(f => apagarFoto(b, f));
  b.produtos.deleteRow(n);
}
