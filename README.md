# Fotos de produtos

App de celular para fotografar produtos, separar por categoria e modelo e anotar nota fiscal e observação.

- Não precisa de conta. Os produtos e as fotos ficam só no aparelho de quem usa, nunca neste repositório.
- O botão **Cópias** gera um arquivo com fotos e planilha, que pode ser aberto em outro aparelho.
- Funciona sem internet depois da primeira abertura.

O endereço com `?teste` no fim abre o app com produtos de exemplo (`exemplos.js`), em um banco de dados separado.

Envio para o Google Drive: cole `google-drive.gs` em script.google.com, troque a senha, implante como app da Web (executar como você, acesso para qualquer pessoa) e informe o link no app em **Cópias**. Nunca grave a senha neste repositório.

Site estático: publicar com GitHub Pages, ramo `main`, pasta raiz. Ao mudar um arquivo, aumente a versão de `CACHE` em `sw.js`.

A fonte Figtree segue a licença em `figtree-LICENSE.txt`.
