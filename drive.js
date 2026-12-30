'use strict';
/* Envio automático para o Google Drive e limpeza das fotos antigas do celular.
   Cada produto guarda: noDrive (fotos já enviadas), enviado (versão enviada) e arquivado (fotos tiradas do celular). */
const Drive = (() => {
  const DIAS = 30;
  // O link para outro celular traz a ligação depois do #, parte que o navegador não manda ao servidor.
  const lerCodigo = t => {
    const m = String(t).match(/#ligar=([\w-]+)/); if (!m) return null;
    try { const [url, senha] = JSON.parse(decodeURIComponent(escape(atob(m[1].replace(/-/g, '+').replace(/_/g, '/'))))); return {url, senha}; } catch { return null; }
  };
  const fazerLink = c => location.origin + location.pathname + '#ligar=' + btoa(unescape(encodeURIComponent(JSON.stringify([c.url, c.senha])))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const valido = u => /^https:\/\/script\.google\.com\/.+\/exec$/.test(u);
  let convite = null;
  const receber = () => {
    const c = lerCodigo(location.hash); if (!location.hash.startsWith('#ligar=')) return;
    history.replaceState(history.state, '', location.pathname + location.search);
    if (c && valido(c.url)) convite = c;
  };
  receber();
  let api, cfg = null, rodando = false, denovo = false, erro = '', tempo;
  const MSG = {senha: 'A senha não confere com a do script.', trocar: 'Troque a senha no script do Google (8 letras ou mais) e publique de novo.',
    cheio: 'O Google Drive está cheio. Libere espaço nele.', rede: 'Sem conexão com o Drive. O envio continua sozinho depois.', falha: 'O Drive não aceitou o envio. Confira o script.'};
  const postar = async (corpo, c = cfg) => {
    let r;
    try { r = await (await fetch(c.url, {method: 'POST', body: JSON.stringify({...corpo, senha: c.senha})})).json(); }
    catch { throw new Error('rede'); }
    if (!r.ok) throw new Error(MSG[r.erro] ? r.erro : 'falha');
    return r;
  };
  const base64 = buf => new Promise((ok, no) => { const l = new FileReader(); l.onload = () => ok(l.result.split(',')[1]); l.onerror = no; l.readAsDataURL(new Blob([buf])); });
  const pendentes = () => api.produtos().filter(p => p.enviado !== p.alterado);
  // Muda só os campos do envio, sem pisar numa edição feita enquanto a foto subia.
  const marcar = async (id, muda) => {
    const p = await api.tx('produtos', 'readonly', s => s('produtos').get(id));
    if (!p) return;
    Object.assign(p, muda);
    await api.tx('produtos', 'readwrite', s => s('produtos').put(p));
    const q = api.produtos().find(x => x.id === id); if (q) Object.assign(q, muda);
  };
  async function enviar(p) {
    const feitas = new Set(p.noDrive || []);
    for (const id of p.fotos) {
      if (feitas.has(id)) continue;
      const b = await api.tx('fotos', 'readonly', s => s('fotos').get(id));
      if (!b) continue;
      await postar({acao: 'foto', id, dados: await base64(b)});
      feitas.add(id); await marcar(p.id, {noDrive: [...feitas]});
    }
    await postar({acao: 'produto', produto: {id: p.id, categoria: p.categoria, modelo: p.modelo, nf: p.nf, obs: p.obs, fotos: p.fotos, quando: api.dataHora(p.criado)}});
    await marcar(p.id, {enviado: p.alterado});
  }
  // Tira do celular as fotos grandes que já estão no Drive: as antigas, ou mais cedo se o espaço apertar.
  async function limpar() {
    let apertado = false;
    try { const e = await navigator.storage.estimate(); apertado = e.usage > .7 * e.quota; } catch {}
    const limite = new Date(Date.now() - (apertado ? 2 : DIAS) * 864e5).toISOString();
    for (const p of api.produtos()) {
      if (p.arquivado === p.alterado || p.enviado !== p.alterado || p.criado > limite) continue;
      const ids = p.fotos.filter(id => (p.noDrive || []).includes(id));
      if (ids.length) await api.tx('fotos', 'readwrite', s => { for (const id of ids) s('fotos').delete(id); });
      await marcar(p.id, {arquivado: p.alterado});
    }
  }
  async function rodar() {
    if (!cfg) return;
    if (rodando) { denovo = true; return; }
    rodando = true; erro = ''; pintar();
    try {
      const fila = await api.tx('meta', 'readonly', s => s('meta').get('drive-excluir')) || [];
      for (const id of fila) {
        await postar({acao: 'excluir', id});
        const agora = await api.tx('meta', 'readonly', s => s('meta').get('drive-excluir')) || [];
        await api.tx('meta', 'readwrite', s => s('meta').put(agora.filter(x => x !== id), 'drive-excluir'));
      }
      for (const p of pendentes().reverse()) { await enviar(p); pintar(); }
      await limpar();
    } catch (e) { erro = MSG[e.message] || MSG.falha; }
    rodando = false; pintar();
    if (denovo) { denovo = false; agendar(); }
  }
  const agendar = () => { clearTimeout(tempo); tempo = setTimeout(rodar, 800); };
  function pintar() {
    const $ = id => document.getElementById(id), n = cfg ? pendentes().length : 0;
    $('drive-form').hidden = !!cfg; $('drive-ligado').hidden = !cfg;
    if (cfg) {
      $('drive-status').textContent = erro || (rodando && n ? `Enviando: faltam ${n}…` : n ? `${n} para enviar.` : 'Tudo enviado para o Drive.');
      $('drive-pasta').href = cfg.pasta;
    }
    $('convite').hidden = !convite;
    $('drive-alerta').hidden = !(cfg && erro && n);
    $('drive-alerta').textContent = erro ? `${n} produto(s) ainda não foram para o Drive. ${erro}` : '';
  }
  return {
    get ligado() { return !!cfg; },
    get pasta() { return cfg?.pasta || ''; },
    agendar, pintar,
    async excluir(ids) {
      if (!cfg) return;
      const fila = await api.tx('meta', 'readonly', s => s('meta').get('drive-excluir')) || [];
      await api.tx('meta', 'readwrite', s => s('meta').put([...fila, ...ids], 'drive-excluir'));
    },
    async iniciar(a) {
      api = a;
      const $ = id => document.getElementById(id);
      const ligar = async (c, botao) => {
        if (!valido(c.url)) return api.avisar('Cole o link que começa com https://script.google.com e termina em /exec, ou o link que você recebeu.');
        botao.disabled = true;
        try { c.pasta = (await postar({acao: 'testar'}, c)).pasta; await api.tx('meta', 'readwrite', s => s('meta').put(c, 'drive')); cfg = c; convite = null; api.avisar('Google Drive ligado'); pintar(); rodar(); }
        catch (e) { api.avisar(MSG[e.message] || MSG.falha); }
        botao.disabled = false;
      };
      $('drive-ligar').onclick = () => {
        const v = $('drive-url').value.trim();
        ligar(lerCodigo(v) || {url: v, senha: $('drive-senha').value}, $('drive-ligar'));
      };
      $('convite-sim').onclick = () => ligar({...convite}, $('convite-sim'));
      $('convite-nao').onclick = () => { convite = null; pintar(); };
      $('drive-link').onclick = async () => {
        const link = fazerLink(cfg);
        try { if (navigator.share) return await navigator.share({text: link}); await navigator.clipboard.writeText(link); api.avisar('Link copiado'); }
        catch (e) { if (e?.name !== 'AbortError') { $('drive-campo').hidden = false; $('drive-campo').value = link; $('drive-campo').select(); } }
      };
      addEventListener('hashchange', () => { receber(); pintar(); });
      $('drive-agora').onclick = rodar;
      // Para quando o Drive é trocado: marca tudo como não enviado. O script ignora fotos que já tem.
      $('drive-tudo').onclick = async () => {
        if (rodando) return api.avisar('Espere o envio atual terminar.');
        for (const p of api.produtos()) await marcar(p.id, {enviado: null, noDrive: []});
        api.avisar('Enviando tudo para o Drive'); rodar();
      };
      $('drive-desligar').onclick = async () => { cfg = null; erro = ''; await api.tx('meta', 'readwrite', s => s('meta').delete('drive')); pintar(); };
      addEventListener('online', agendar);
      document.addEventListener('visibilitychange', () => { if (!document.hidden) agendar(); });
      cfg = await api.tx('meta', 'readonly', s => s('meta').get('drive')) || null;
      pintar(); agendar();
    },
  };
})();
