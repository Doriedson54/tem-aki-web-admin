export const appMeta = {
  name: "Tem Aki no Bairro",
  version: __APP_VERSION__,
  favoritesStorageKey: "temaki-app-favorites",
  developer: {
    name: "Doriedson Serra",
    fullName: "Doriedson de Jesus Barros Serra",
    email: "dsdodo18@hotmail.com",
    phoneLabel: "(98) 98147-0668",
    phoneHref: "+5598981470668",
    address: "Travessa 11, 33, Quadra 11A, Nova Terra, São José de Ribamar - MA, CEP 65117-382",
  },
  infoLinks: [
    { label: "Política de Privacidade", to: "/politica-de-privacidade" },
    { label: "Termos de Serviço", to: "/terms-of-use" },
    { label: "Sobre o Aplicativo", to: "/about" },
  ],
} as const;
