import { randomUUID } from 'node:crypto';
import type { APIResponse } from '@playwright/test';
import { test, expect } from '../src/fixtures';
import { novoProduto, novoUsuarioComum } from '../src/dados/fabrica';
import { MENSAGENS } from '../src/dados/mensagens';
import { conferirEstoque } from '../src/verificacoes';

test.describe('Autorização adicional', { tag: '@regression' }, () => {
  for (const credencial of [
    { nome: 'ausente', token: '' },
    { nome: 'inválido', token: 'Bearer token-invalido' },
  ]) {
    for (const operacao of ['cadastrar', 'editar', 'excluir'] as const) {
      test(`não permite ${operacao} produto com token ${credencial.nome}`, async ({
        api,
        massa,
        adminComProdutos,
      }) => {
        const [produto] = adminComProdutos.produtos;
        const novo = novoProduto();
        const { _id, ...dados } = produto;
        let resposta: APIResponse;
        if (operacao === 'cadastrar') {
          const cadastro = await api.produtos.cadastrar(novo, credencial.token);
          if (cadastro.status() === 201) {
            massa.guardarProduto((await cadastro.jsonSucesso())._id, adminComProdutos.token);
          }
          resposta = cadastro;
        } else if (operacao === 'editar') {
          resposta = await api.produtos.editar(
            _id,
            { ...dados, preco: dados.preco + 1 },
            credencial.token,
          );
        } else {
          resposta = await api.produtos.excluir(_id, credencial.token);
        }
        expect(resposta.status()).toBe(401);
        expect(await resposta.json()).toEqual({ message: MENSAGENS.tokenInvalido });
        const consulta = await api.produtos.buscarPorId(_id);
        expect(consulta.status()).toBe(200);
        expect(await consulta.json()).toEqual(produto);
        const lista = await api.produtos.listar();
        expect(lista.status()).toBe(200);
        expect((await lista.jsonSucesso()).produtos.some((item) => item.nome === novo.nome)).toBe(
          false,
        );
      });
    }

    test(`não conclui compra com token ${credencial.nome}`, async ({
      api,
      adminComProdutos,
      clienteLogado,
    }) => {
      const [produto] = adminComProdutos.produtos;
      const cadastro = await api.carrinhos.cadastrar(
        [{ idProduto: produto._id, quantidade: 2 }],
        clienteLogado.token,
      );
      expect(cadastro.status()).toBe(201);
      const { _id } = await cadastro.jsonSucesso();
      const resposta = await api.carrinhos.concluirCompra(credencial.token);
      expect(resposta.status()).toBe(401);
      expect(await resposta.json()).toEqual({ message: MENSAGENS.tokenInvalido });
      const carrinho = await api.carrinhos.buscarPorId(_id);
      expect(carrinho.status()).toBe(200);
      expect(await carrinho.json()).toMatchObject({ _id, idUsuario: clienteLogado.idUsuario });
      await conferirEstoque(api, produto, produto.quantidade - 2);
    });
  }

  for (const operacao of ['cancelar', 'concluir'] as const) {
    test(`${operacao} sem carrinho próprio não afeta outro cliente`, async ({
      api,
      adminComProdutos,
      clienteLogado,
      outroClienteLogado,
    }) => {
      const [produto] = adminComProdutos.produtos;
      const cadastro = await api.carrinhos.cadastrar(
        [{ idProduto: produto._id, quantidade: 2 }],
        outroClienteLogado.token,
      );
      expect(cadastro.status()).toBe(201);
      const { _id } = await cadastro.jsonSucesso();
      const resposta =
        operacao === 'cancelar'
          ? await api.carrinhos.cancelarCompra(clienteLogado.token)
          : await api.carrinhos.concluirCompra(clienteLogado.token);
      expect(resposta.status()).toBe(200);
      expect(await resposta.json()).toEqual({ message: MENSAGENS.usuarioSemCarrinho });
      const carrinho = await api.carrinhos.buscarPorId(_id);
      expect(carrinho.status()).toBe(200);
      expect(await carrinho.json()).toEqual({
        _id,
        idUsuario: outroClienteLogado.idUsuario,
        produtos: [{ idProduto: produto._id, quantidade: 2, precoUnitario: produto.preco }],
        quantidadeTotal: 2,
        precoTotal: produto.preco * 2,
      });
      await conferirEstoque(api, produto, produto.quantidade - 2);
    });
  }
});

test.describe('Atualização de usuários', { tag: '@regression' }, () => {
  test('não atualiza usuário com email já usado por outro', async ({
    api,
    clienteLogado,
    outroClienteLogado,
  }) => {
    const resposta = await api.usuarios.editar(clienteLogado.idUsuario, {
      ...clienteLogado.dados,
      email: outroClienteLogado.dados.email,
    });
    expect(resposta.status()).toBe(400);
    expect(await resposta.json()).toEqual({ message: MENSAGENS.emailJaUtilizado });
    for (const usuario of [clienteLogado, outroClienteLogado]) {
      const consulta = await api.usuarios.buscarPorId(usuario.idUsuario);
      expect(consulta.status()).toBe(200);
      expect(await consulta.json()).toEqual({ ...usuario.dados, _id: usuario.idUsuario });
    }
  });

  test('trocar senha invalida login antigo e permite login com a nova', async ({
    api,
    massa,
    clienteLogado,
  }) => {
    const novaSenha = `senha-${randomUUID()}`;
    const resposta = await api.usuarios.editar(clienteLogado.idUsuario, {
      ...clienteLogado.dados,
      password: novaSenha,
    });
    expect(resposta.status()).toBe(200);
    expect(await resposta.json()).toEqual({ message: MENSAGENS.registroAlterado });
    const novoLogin = await api.login.entrar(clienteLogado.dados.email, novaSenha);
    expect(novoLogin.status()).toBe(200);
    massa.guardarToken(clienteLogado.idUsuario, (await novoLogin.jsonSucesso()).authorization);
    const loginAntigo = await api.login.entrar(
      clienteLogado.dados.email,
      clienteLogado.dados.password,
    );
    expect(loginAntigo.status()).toBe(401);
    expect(await loginAntigo.json()).toEqual({ message: MENSAGENS.loginInvalido });
    const consulta = await api.usuarios.buscarPorId(clienteLogado.idUsuario);
    expect(consulta.status()).toBe(200);
    expect(await consulta.json()).toEqual({
      ...clienteLogado.dados,
      password: novaSenha,
      _id: clienteLogado.idUsuario,
    });
  });
});

test.describe('Validações adicionais', { tag: '@regression' }, () => {
  for (const campo of ['nome', 'preco', 'descricao', 'quantidade'] as const) {
    test(`não cadastra produto sem ${campo}`, async ({ request, api, massa, adminLogado }) => {
      const produto = novoProduto();
      const invalido: Partial<typeof produto> = { ...produto };
      delete invalido[campo];
      const resposta = await request.post('/produtos', {
        data: invalido,
        headers: { Authorization: adminLogado.token },
      });
      if (resposta.status() === 201) {
        const corpo: unknown = await resposta.json();
        if (
          typeof corpo !== 'object' ||
          corpo === null ||
          !('_id' in corpo) ||
          typeof corpo._id !== 'string'
        )
          throw new Error('Produto criado inesperadamente sem ID para limpeza');
        massa.guardarProduto(corpo._id, adminLogado.token);
      }
      expect(resposta.status()).toBe(400);
      expect(await resposta.json()).toMatchObject({ [campo]: expect.any(String) });
      const lista = await api.produtos.listar();
      expect(lista.status()).toBe(200);
      expect((await lista.jsonSucesso()).produtos.some((item) => item.nome === produto.nome)).toBe(
        false,
      );
    });

    test(`não atualiza produto sem ${campo}`, async ({ request, api, adminComProdutos }) => {
      const [produto] = adminComProdutos.produtos;
      const { _id, ...dados } = produto;
      const invalido: Partial<typeof dados> = { ...dados };
      delete invalido[campo];
      const resposta = await request.put(`/produtos/${_id}`, {
        data: invalido,
        headers: { Authorization: adminComProdutos.token },
      });
      expect(resposta.status()).toBe(400);
      expect(await resposta.json()).toMatchObject({ [campo]: expect.any(String) });
      const consulta = await api.produtos.buscarPorId(_id);
      expect(consulta.status()).toBe(200);
      expect(await consulta.json()).toEqual(produto);
    });
  }

  for (const campo of ['preco', 'quantidade'] as const) {
    for (const operacao of ['cadastrar', 'editar'] as const) {
      test(`não permite ${operacao} produto com ${campo} não numérico`, async ({
        request,
        api,
        massa,
        adminComProdutos,
      }) => {
        const [produto] = adminComProdutos.produtos;
        const novo = novoProduto();
        const { _id, ...dados } = produto;
        const invalido = { ...(operacao === 'cadastrar' ? novo : dados), [campo]: 'inválido' };
        const resposta =
          operacao === 'cadastrar'
            ? await request.post('/produtos', {
                data: invalido,
                headers: { Authorization: adminComProdutos.token },
              })
            : await request.put(`/produtos/${_id}`, {
                data: invalido,
                headers: { Authorization: adminComProdutos.token },
              });
        if (operacao === 'cadastrar' && resposta.status() === 201) {
          const corpo: unknown = await resposta.json();
          if (
            typeof corpo !== 'object' ||
            corpo === null ||
            !('_id' in corpo) ||
            typeof corpo._id !== 'string'
          )
            throw new Error('Produto criado inesperadamente sem ID para limpeza');
          massa.guardarProduto(corpo._id, adminComProdutos.token);
        }
        expect(resposta.status()).toBe(400);
        expect(await resposta.json()).toMatchObject({ [campo]: expect.any(String) });
        const consulta = await api.produtos.buscarPorId(_id);
        expect(consulta.status()).toBe(200);
        expect(await consulta.json()).toEqual(produto);
        const lista = await api.produtos.listar();
        expect((await lista.jsonSucesso()).produtos.some((item) => item.nome === novo.nome)).toBe(
          false,
        );
      });
    }
  }

  for (const caso of [
    { nome: 'fracionária', quantidade: 1.5 },
    { nome: 'não numérica', quantidade: 'inválida' },
    { nome: 'ausente', quantidade: undefined },
  ]) {
    test(`não cria carrinho com quantidade ${caso.nome}`, async ({
      request,
      api,
      adminComProdutos,
      clienteLogado,
    }) => {
      const [produto] = adminComProdutos.produtos;
      const resposta = await request.post('/carrinhos', {
        data: { produtos: [{ idProduto: produto._id, quantidade: caso.quantidade }] },
        headers: { Authorization: clienteLogado.token },
      });
      expect(resposta.status()).toBe(400);
      expect(await resposta.json()).toMatchObject({ 'produtos[0].quantidade': expect.any(String) });
      const carrinhos = await api.carrinhos.listarDoUsuario(clienteLogado.idUsuario);
      expect(carrinhos.status()).toBe(200);
      expect(await carrinhos.json()).toEqual({ quantidade: 0, carrinhos: [] });
      await conferirEstoque(api, produto, produto.quantidade);
    });
  }
});

test.describe('Consultas e ciclo de recursos', { tag: '@regression' }, () => {
  for (const recurso of ['usuarios', 'produtos', 'carrinhos'] as const) {
    test(`consulta ${recurso} inexistente por ID`, async ({ request }) => {
      const mensagens = {
        usuarios: MENSAGENS.usuarioNaoEncontrado,
        produtos: MENSAGENS.produtoNaoEncontrado,
        carrinhos: MENSAGENS.carrinhoNaoEncontrado,
      };
      const resposta = await request.get(
        `/${recurso}/${randomUUID().replaceAll('-', '').slice(0, 16)}`,
      );
      expect(resposta.status()).toBe(400);
      expect(await resposta.json()).toEqual({ message: mensagens[recurso] });
    });
  }

  test('filtra usuários pelo email e retorna lista vazia para email inexistente', async ({
    request,
    clienteLogado,
  }) => {
    const resposta = await request.get('/usuarios', {
      params: { email: clienteLogado.dados.email },
    });
    expect(resposta.status()).toBe(200);
    expect(await resposta.json()).toEqual({
      quantidade: 1,
      usuarios: [{ ...clienteLogado.dados, _id: clienteLogado.idUsuario }],
    });
    const vazio = await request.get('/usuarios', { params: { email: novoUsuarioComum().email } });
    expect(vazio.status()).toBe(200);
    expect(await vazio.json()).toEqual({ quantidade: 0, usuarios: [] });
  });

  test('filtra produtos pelo nome e retorna lista vazia para nome inexistente', async ({
    request,
    adminComProdutos,
  }) => {
    const [produto] = adminComProdutos.produtos;
    const resposta = await request.get('/produtos', { params: { nome: produto.nome } });
    expect(resposta.status()).toBe(200);
    expect(await resposta.json()).toEqual({ quantidade: 1, produtos: [produto] });
    const vazio = await request.get('/produtos', { params: { nome: novoProduto().nome } });
    expect(vazio.status()).toBe(200);
    expect(await vazio.json()).toEqual({ quantidade: 0, produtos: [] });
  });

  test('filtra carrinhos pelo ID e não retorna o carrinho de outro cliente', async ({
    request,
    api,
    adminComProdutos,
    clienteLogado,
    outroClienteLogado,
  }) => {
    const [produto] = adminComProdutos.produtos;
    const primeiro = await api.carrinhos.cadastrar(
      [{ idProduto: produto._id, quantidade: 1 }],
      clienteLogado.token,
    );
    expect(primeiro.status()).toBe(201);
    const { _id } = await primeiro.jsonSucesso();
    const segundo = await api.carrinhos.cadastrar(
      [{ idProduto: produto._id, quantidade: 1 }],
      outroClienteLogado.token,
    );
    expect(segundo.status()).toBe(201);
    const resposta = await request.get('/carrinhos', { params: { _id } });
    expect(resposta.status()).toBe(200);
    expect(await resposta.json()).toEqual({
      quantidade: 1,
      carrinhos: [
        {
          _id,
          idUsuario: clienteLogado.idUsuario,
          produtos: [{ idProduto: produto._id, quantidade: 1, precoUnitario: produto.preco }],
          quantidadeTotal: 1,
          precoTotal: produto.preco,
        },
      ],
    });
    const vazio = await request.get('/carrinhos', {
      params: { _id: randomUUID().replaceAll('-', '').slice(0, 16) },
    });
    expect(vazio.status()).toBe(200);
    expect(await vazio.json()).toEqual({ quantidade: 0, carrinhos: [] });
  });

  test('PUT de usuário inexistente cria novo registro', async ({ request, api, massa }) => {
    const usuario = novoUsuarioComum();
    const resposta = await request.put(
      `/usuarios/${randomUUID().replaceAll('-', '').slice(0, 16)}`,
      {
        data: usuario,
      },
    );
    expect(resposta.status()).toBe(201);
    const corpo: unknown = await resposta.json();
    if (
      typeof corpo !== 'object' ||
      corpo === null ||
      !('_id' in corpo) ||
      typeof corpo._id !== 'string'
    )
      throw new Error('Criação sem ID para limpeza');
    massa.guardarUsuario(corpo._id);
    expect(corpo).toEqual({ message: MENSAGENS.cadastroComSucesso, _id: expect.any(String) });
    const consulta = await api.usuarios.buscarPorId(corpo._id);
    expect(consulta.status()).toBe(200);
    expect(await consulta.json()).toEqual({ ...usuario, _id: corpo._id });
  });

  test('PUT de produto inexistente cria novo registro', async ({
    request,
    api,
    massa,
    adminLogado,
  }) => {
    const produto = novoProduto();
    const resposta = await request.put(
      `/produtos/${randomUUID().replaceAll('-', '').slice(0, 16)}`,
      {
        data: produto,
        headers: { Authorization: adminLogado.token },
      },
    );
    expect(resposta.status()).toBe(201);
    const corpo: unknown = await resposta.json();
    if (
      typeof corpo !== 'object' ||
      corpo === null ||
      !('_id' in corpo) ||
      typeof corpo._id !== 'string'
    )
      throw new Error('Criação sem ID para limpeza');
    massa.guardarProduto(corpo._id, adminLogado.token);
    expect(corpo).toEqual({ message: MENSAGENS.cadastroComSucesso, _id: expect.any(String) });
    const consulta = await api.produtos.buscarPorId(corpo._id);
    expect(consulta.status()).toBe(200);
    expect(await consulta.json()).toEqual({ ...produto, _id: corpo._id });
  });

  test('repetir exclusão de usuário informa que nenhum registro foi excluído', async ({
    api,
    massa,
    clienteLogado,
  }) => {
    const primeira = await api.usuarios.excluir(clienteLogado.idUsuario);
    expect(primeira.status()).toBe(200);
    expect(await primeira.json()).toEqual({ message: MENSAGENS.registroExcluido });
    massa.confirmarUsuarioExcluido(clienteLogado.idUsuario);
    const segunda = await api.usuarios.excluir(clienteLogado.idUsuario);
    expect(segunda.status()).toBe(200);
    expect(await segunda.json()).toEqual({ message: 'Nenhum registro excluído' });
    const consulta = await api.usuarios.buscarPorId(clienteLogado.idUsuario);
    expect(consulta.status()).toBe(400);
    expect(await consulta.json()).toEqual({ message: MENSAGENS.usuarioNaoEncontrado });
  });

  test('repetir exclusão de produto informa que nenhum registro foi excluído', async ({
    api,
    massa,
    adminComProdutos,
  }) => {
    const [produto] = adminComProdutos.produtos;
    const primeira = await api.produtos.excluir(produto._id, adminComProdutos.token);
    expect(primeira.status()).toBe(200);
    expect(await primeira.json()).toEqual({ message: MENSAGENS.registroExcluido });
    massa.confirmarProdutoExcluido(produto._id);
    const segunda = await api.produtos.excluir(produto._id, adminComProdutos.token);
    expect(segunda.status()).toBe(200);
    expect(await segunda.json()).toEqual({ message: 'Nenhum registro excluído' });
    const consulta = await api.produtos.buscarPorId(produto._id);
    expect(consulta.status()).toBe(400);
    expect(await consulta.json()).toEqual({ message: MENSAGENS.produtoNaoEncontrado });
  });
});
