import type { TestInfo } from '@playwright/test';
import type { ServeRest } from './api/serverest';

/**
 * Anota tudo o que o teste criou para apagar no final.
 *
 * Os dados são removidos ao final para evitar resíduos no ambiente e
 * manter cada execução independente da anterior.
 */
export class MassaDeTeste {
  private idsUsuarios: string[] = [];
  private tokensPorUsuario = new Map<string, string>();
  // Cada produto guarda o token do admin que o criou: só ele pode excluí-lo.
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

    // A ordem importa: a API não deixa excluir produto que está em carrinho,
    // nem usuário que tem carrinho. Então primeiro os carrinhos saem (cancelando,
    // para o estoque voltar), depois os produtos e por último os usuários.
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
