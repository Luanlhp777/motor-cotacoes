"use client";

import { Estado } from "../estado";

export default function Erro({ reset }: { reset: () => void }) {
  return <Estado texto="Não foi possível carregar as configurações. Confira sua conexão e seu acesso." tentar={reset}/>;
}
