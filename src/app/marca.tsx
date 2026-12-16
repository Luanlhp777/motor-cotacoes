import Image from "next/image";

export function Marca({ escura = false, simbolo = false }: { escura?: boolean; simbolo?: boolean }) {
  const variante = escura ? "escuro" : "claro";
  return <Image className={simbolo ? "kf-simbolo" : "kf-marca"} alt="KartFlux"
    src={`/kartflux/${simbolo ? "simbolo" : "logo"}-${variante}.svg`}
    width={simbolo ? 64 : 332} height={64} unoptimized loading="eager"/>;
}
