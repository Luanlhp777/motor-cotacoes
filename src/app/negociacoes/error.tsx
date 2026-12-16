"use client";

import { Estado } from "../estado";

export default function Erro({ reset }: { reset: () => void }) {
  return <Estado texto="Não foi possível carregar os dados da carteira." tentar={reset}/>;
}
