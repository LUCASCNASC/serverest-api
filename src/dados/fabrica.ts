import { randomUUID } from 'node:crypto';
import { fakerPT_BR as faker } from '@faker-js/faker';
import type { Produto, Usuario } from '../tipos';

// The ServeRest database is cleared every night, so tests must not rely
// on pre-existing data. Everything is created at runtime with unique values
// to avoid collisions with data created by others in the shared environment
// (user emails and product names must be unique).

function sufixoUnico(): string {
  return randomUUID().replaceAll('-', '');
}

function novoUsuario(administrador: Usuario['administrador']): Usuario {
  return {
    nome: faker.person.fullName(),
    email: `qa.${sufixoUnico()}@teste.com.br`.toLowerCase(),
    password: faker.internet.password({ length: 12 }),
    administrador,
  };
}

/** Administrator: the only profile allowed to create products. */
export function novoUsuarioAdministrador(): Usuario {
  return novoUsuario('true');
}

/** Regular user (customer): can make purchases but cannot create products. */
export function novoUsuarioComum(): Usuario {
  return novoUsuario('false');
}

export function novoProduto(): Produto {
  return {
    nome: `${faker.commerce.productName()} ${sufixoUnico()}`,
    preco: faker.number.int({ min: 10, max: 1000 }),
    descricao: faker.commerce.productDescription(),
    quantidade: 10,
  };
}
