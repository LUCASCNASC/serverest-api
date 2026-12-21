import type { TestInfo } from '@playwright/test';
import type { ServeRest } from './api/serverest';

/**
 * Records everything created by a test so it can be deleted afterward.
 *
 * Removing test data prevents leftovers in the environment and keeps each
 * execution independent from previous runs.
 */
export class MassaDeTeste {
  private idsUsuarios: string[] = [];
  private tokensPorUsuario = new Map<string, string>();
  // Each product stores its creator's admin token, since only that admin can delete it.
  private produtos: { idProduto: string; tokenAdmin: string }[] = [];

  guardarUsuario(idUsuario: string) {
    this.idsUsuarios.push(idUsuario);
  }

  confirmarUsuarioExcluido(idUsuario: string) {
    this.idsUsuarios = this.idsUsuarios.filter((id) => id !== idUsuario);
    this.tokensPorUsuario.delete(idUsuario);
  }

  guardarToken(idUsuario: string, token: string) {
    this.tokensPorUsuario.set(idUsuario, token);
  }

  guardarProduto(idProduto: string, tokenAdmin: string) {
    this.produtos.push({ idProduto, tokenAdmin });
  }

  confirmarProdutoExcluido(idProduto: string) {
    this.produtos = this.produtos.filter((produto) => produto.idProduto !== idProduto);
  }

  async limpar(api: ServeRest): Promise<string[]> {
    const falhas: string[] = [];

    const executarLimpeza = async (
      descricao: string,
      operacao: () => Promise<{ status(): number }>,
    ) => {
      let ultimoErro = '';

      for (let tentativa = 1; tentativa <= 3; tentativa++) {
        try {
          const resposta = await operacao();
          const status = resposta.status();
          if (status === 200) return;

          ultimoErro = `HTTP ${status}`;
          if (status !== 429 && status < 500) break;
        } catch (erro) {
          ultimoErro = erro instanceof Error ? erro.message : String(erro);
        }

        if (tentativa < 3) {
          await new Promise((resolve) => setTimeout(resolve, 250 * tentativa));
        }
      }

      falhas.push(`${descricao}: ${ultimoErro}`);
    };

    // Order matters: the API will not delete products in a cart or users who
    // have a cart. Cancel carts first to restore stock, then delete products,
    // and finally delete users.
    for (const token of this.tokensPorUsuario.values()) {
      await executarLimpeza('Cancelar carrinho do token de teste', () =>
        api.carrinhos.cancelarCompra(token),
      );
    }
    for (const { idProduto, tokenAdmin } of this.produtos) {
      await executarLimpeza(`Excluir produto ${idProduto}`, () =>
        api.produtos.excluir(idProduto, tokenAdmin),
      );
    }
    for (const idUsuario of this.idsUsuarios) {
      await executarLimpeza(`Excluir usuário ${idUsuario}`, () => api.usuarios.excluir(idUsuario));
    }

    return falhas;
  }
}

export async function reportarFalhasDeLimpeza(falhas: string[], testInfo: TestInfo) {
  if (falhas.length === 0) return;

  const detalhes = falhas.join('\n');
  console.warn(`Falha ao limpar dados de teste:\n${detalhes}`);
  testInfo.annotations.push({ type: 'falha de limpeza', description: detalhes });
  await testInfo.attach('falhas-limpeza-dados-de-teste', {
    body: detalhes,
    contentType: 'text/plain',
  });
}
