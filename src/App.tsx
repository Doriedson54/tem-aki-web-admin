import { useEffect, useMemo, useState } from "react";
import { BrowserRouter as Router, Routes, Route, useLocation, Outlet, Link, Navigate, useNavigate } from "react-router-dom";
import { ArrowLeft, CalendarDays, ChevronDown, CircleCheckBig, Copyright, Grid2x2, Heart, Home as HomeIcon, Info, LocateFixed, Mail, MapPin, MapPinned, Menu, MessageCircle, Rocket, ShieldCheck, Smartphone, Tag, UserRound, X } from "lucide-react";
import { MainLayout } from "./layouts/MainLayout";
import { Home } from "./pages/Home";
import { Directory } from "./pages/Directory";
import { Login } from "./pages/Login";
import { About } from "./pages/About";
import { BusinessDetails } from "./pages/BusinessDetails";
import { Download } from "./pages/Download";
import { AppHome } from "./pages/AppHome";
import { AppDirectory } from "./pages/AppDirectory";
import { AppBusinessDetails } from "./pages/AppBusinessDetails";
import { TerritoryEntry } from "./pages/TerritoryEntry";
import { AdminLayout } from "./layouts/AdminLayout";
import { Dashboard } from "./pages/admin/Dashboard";
import { BusinessList } from "./pages/admin/BusinessList";
import { BusinessGallery } from "./pages/admin/BusinessGallery";
import { CategoryList } from "./pages/admin/CategoryList";
import { SubcategoryList } from "./pages/admin/SubcategoryList";
import { ReviewList } from "./pages/admin/ReviewList";
import { Statistics } from "./pages/admin/Statistics";
import { BusinessForm } from "./pages/admin/BusinessForm";
import { BillingLinks } from "./pages/admin/BillingLinks";
import { BillingManagement } from "./pages/admin/BillingManagement";
import { SharedReport } from "./pages/SharedReport";
import { BillingEntry } from "./pages/billing/BillingEntry";
import { BillingAssociate } from "./pages/billing/BillingAssociate";
import { MyFavorites } from "./pages/MyFavorites";
import { Profile } from "./pages/Profile";
import { Geolocation } from "./pages/Geolocation";
import { OwnerDashboard } from "./pages/OwnerDashboard";
import { AppNearby } from "./pages/AppNearby";
import { AuthProvider } from "./contexts/AuthContext";
import { PrivateRoute } from "./components/PrivateRoute";
import { Card } from "./components/ui/Card";
import { appLogo } from "./config/branding";
import { appMeta } from "./config/appMeta";
import { LegalDocumentBody } from "./components/LegalDocument";
import { privacyPolicyDocument, termsOfServiceDocument, type LegalDocument } from "./content/legalDocuments";
import { buildWhatsAppLink } from "./lib/businessLocation";
import {
  EMPTY_TERRITORY,
  buildTerritorySearch,
  readStoredTerritory,
  readTerritorySelection,
  type TerritorySelection,
} from "./lib/territorySelection";

const PRIVACY_EMAIL_SUBJECT = encodeURIComponent("Solicitação LGPD - Titular de dados");

function PrivacyRequestSection() {
  const whatsappLink = buildWhatsAppLink(
    appMeta.developer.phoneHref,
    "Olá! Gostaria de exercer meus direitos como titular de dados (LGPD) no Tem Aki no Bairro.",
  );

  return (
    <div className="space-y-space-3 border-t border-border-subtle pt-space-4">
      <div className="text-text-lg font-bold text-text-primary">Privacidade e LGPD</div>
      <p className="text-text-sm text-text-secondary">
        Este é o canal para exercer seus direitos como titular de dados pessoais (confirmação de tratamento, acesso,
        correção, anonimização, eliminação e informação sobre compartilhamento) e para dúvidas sobre a{" "}
        <Link to="/politica-de-privacidade" className="text-action-primary hover:underline font-semibold">
          Política de Privacidade
        </Link>
        .
      </p>
      <p className="text-text-sm text-text-secondary">
        Ao enviar sua solicitação, informe nome completo, um canal para resposta, a descrição objetiva do pedido e, se
        aplicável, o estabelecimento ou a conta relacionada. Responderemos nos prazos previstos na LGPD.
      </p>
      <div className="flex flex-wrap gap-space-3">
        <a
          className="inline-flex items-center gap-space-2 rounded-radius-xl border border-border-subtle px-space-3 py-space-2 text-text-sm font-semibold text-action-primary hover:underline"
          href={`mailto:${appMeta.developer.email}?subject=${PRIVACY_EMAIL_SUBJECT}`}
        >
          <Mail className="h-4 w-4" />
          Solicitar por e-mail
        </a>
        {whatsappLink && (
          <a
            className="inline-flex items-center gap-space-2 rounded-radius-xl border border-border-subtle px-space-3 py-space-2 text-text-sm font-semibold text-action-primary hover:underline"
            href={whatsappLink}
            target="_blank"
            rel="noreferrer"
          >
            <MessageCircle className="h-4 w-4" />
            Falar no WhatsApp
          </a>
        )}
      </div>
    </div>
  );
}

function ScrollToTop() {
  const location = useLocation();

  useEffect(() => {
    const hash = location.hash?.trim();
    if (hash && hash.startsWith("#")) {
      const el = document.getElementById(hash.slice(1));
      if (el) {
        el.scrollIntoView({ block: "start" });
        return;
      }
    }
    window.scrollTo({ top: 0, left: 0 });
  }, [location.key, location.hash]);

  return null;
}

function OfflineNotice() {
  const [isOffline, setIsOffline] = useState(() => typeof navigator !== "undefined" && !navigator.onLine);

  useEffect(() => {
    const updateStatus = () => {
      setIsOffline(!navigator.onLine);
    };

    window.addEventListener("online", updateStatus);
    window.addEventListener("offline", updateStatus);

    return () => {
      window.removeEventListener("online", updateStatus);
      window.removeEventListener("offline", updateStatus);
    };
  }, []);

  if (!isOffline) return null;

  return (
    <div className="fixed bottom-4 left-4 right-4 z-[60] pointer-events-none">
      <div className="mx-auto max-w-2xl rounded-radius-xl border border-amber-300 bg-amber-50 px-space-4 py-space-3 text-text-sm text-amber-900 shadow-lg">
        Você está sem internet. O aplicativo continua disponível no modo offline, mas buscas e dados em tempo real podem não carregar até a conexão voltar.
      </div>
    </div>
  );
}

function StaticTextPage({ document }: { document: LegalDocument }) {
  return (
    <div className="container mx-auto px-space-4 py-space-12">
      <h1 className="text-text-3xl font-bold text-text-primary mb-space-6">{document.title}</h1>
      <Card className="border-border-subtle">
        <LegalDocumentBody document={document} />
      </Card>
    </div>
  );
}

function DeveloperContactsPage() {
  return (
    <div className="container mx-auto px-space-4 py-space-12">
      <h1 className="text-text-3xl font-bold text-text-primary mb-space-6">Contatos do Desenvolvedor</h1>
      <Card className="border-border-subtle">
        <div className="space-y-space-4">
          <div className="text-text-xl font-bold text-text-primary">{appMeta.developer.name}</div>
          <div className="space-y-space-2">
            <div className="text-text-sm text-text-muted font-semibold">Email</div>
            <a className="text-action-primary hover:underline font-semibold" href={`mailto:${appMeta.developer.email}`}>
              {appMeta.developer.email}
            </a>
          </div>
          <div className="space-y-space-2">
            <div className="text-text-sm text-text-muted font-semibold">Telefone</div>
            <a className="text-action-primary hover:underline font-semibold" href={`tel:${appMeta.developer.phoneHref}`}>
              {appMeta.developer.phoneLabel}
            </a>
          </div>
          <PrivacyRequestSection />
        </div>
      </Card>
    </div>
  );
}

function AppBackButton() {
  const navigate = useNavigate();

  const handleBack = () => {
    if (typeof window !== "undefined" && window.history.length > 1) {
      navigate(-1);
      return;
    }

    navigate("/app/bairro");
  };

  return (
    <button
      type="button"
      onClick={handleBack}
      className="inline-flex items-center gap-space-2 rounded-radius-xl border border-border-subtle bg-white px-space-3 py-space-2 text-text-sm font-semibold text-text-primary shadow-sm"
    >
      <ArrowLeft className="h-4 w-4 text-action-primary" />
      Voltar
    </button>
  );
}

function AppInstitutionalShell({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="container mx-auto px-space-4 py-space-5 md:py-space-8">
      <div className="mx-auto max-w-3xl space-y-space-4">
        <AppBackButton />
        <div className="space-y-space-1">
          <h1 className="text-text-2xl font-bold text-text-primary">{title}</h1>
        </div>
        {children}
      </div>
    </div>
  );
}

function AppStaticTextPage({ document }: { document: LegalDocument }) {
  return (
    <AppInstitutionalShell title={document.title}>
      <Card className="border-border-subtle bg-white">
        <LegalDocumentBody document={document} />
      </Card>
    </AppInstitutionalShell>
  );
}

function AppDeveloperContactsPage() {
  return (
    <AppInstitutionalShell title="Contatos do Desenvolvedor">
      <Card className="border-border-subtle bg-white">
        <div className="space-y-space-4">
          <div className="text-text-lg font-bold text-text-primary">{appMeta.developer.name}</div>
          <div className="space-y-space-2">
            <div className="text-text-sm font-semibold text-text-muted">E-mail</div>
            <a className="text-text-sm font-semibold text-action-primary hover:underline" href={`mailto:${appMeta.developer.email}`}>
              {appMeta.developer.email}
            </a>
          </div>
          <div className="space-y-space-2">
            <div className="text-text-sm font-semibold text-text-muted">Telefone</div>
            <a className="text-text-sm font-semibold text-action-primary hover:underline" href={`tel:${appMeta.developer.phoneHref}`}>
              {appMeta.developer.phoneLabel}
            </a>
          </div>
          <PrivacyRequestSection />
        </div>
      </Card>
    </AppInstitutionalShell>
  );
}

function AppAboutPage() {
  const currentRelease = {
    version: appMeta.version,
    codename: "Atualização de Navegação e Localização",
    date: "03/09/2026",
    changes: [
      "Botão 'Usar minha localização' na página Negócios Próximos renovado com cores temáticas do app para máxima legibilidade;",
      "Efeito 3D interativo aplicado ao botão de localização (sensação de pressionar ao tocar), alinhado ao padrão dos botões de Redes Sociais;",
      "Redes Sociais em seção própria no Menu Hambúrguer (fora de Institucional) e sempre visível, com organização visual aprimorada;",
      "Melhorias na usabilidade mobile: altura do botão de localização aumentada e estados de hover/disabled refinados.",
    ],
  };

  const previousRelease = {
    version: "1.0.4",
    codename: "Atualização do Menu e Redes Sociais",
    date: "28/08/2026",
    changes: [
      "Redes Sociais movida para seção própria no Menu Hambúrguer, abaixo de Institucional e sempre visível;",
      "Efeito 3D interativo nos botões de Facebook e Instagram (sensação de pressionar ao tocar);",
      "Manutenção das cores temáticas dos ícones e botões de redes sociais;",
      "Melhor organização visual das seções Institucional e Redes Sociais no menu lateral.",
    ],
  };

  const olderRelease = {
    version: "1.0.3",
    codename: "Atualização de Navegação",
    date: "25/07/2026",
    changes: [
      "Compatibilidade com Android 16 (Target SDK 36);",
      "Melhor legibilidade do Menu Hambúrguer;",
      "Fundo semitransparente durante a navegação;",
      "Nova apresentação da tela Sobre o Aplicativo;",
      "Inclusão do Histórico de Versões;",
      "Melhorias de estabilidade e desempenho.",
    ],
  };

  const versionHistory = [currentRelease, previousRelease, olderRelease];

  return (
    <AppInstitutionalShell title="Sobre o Aplicativo">
      <Card className="overflow-hidden border-border-subtle bg-white">
        <div className="flex flex-col items-center gap-space-4 px-space-5 py-space-6 text-center md:px-space-8 md:py-space-8">
          <img src={appLogo} alt="Tem Aki no Bairro" className="h-20 w-auto object-contain md:h-24" />
          <p className="max-w-2xl text-text-sm leading-relaxed text-text-secondary md:text-text-base">
            Tem Aki no Bairro é um aplicativo criado para aproximar moradores dos comércios, prestadores de serviços,
            profissionais liberais e instituições da região, facilitando a busca por produtos e serviços próximos de
            forma rápida, prática e organizada.
          </p>
        </div>
      </Card>

      <Card className="border-border-subtle bg-white">
        <div className="space-y-space-4 p-space-5 md:p-space-6">
          <div className="flex items-center gap-space-3">
            <span className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-[#FFF1E2] text-[#B86A1A]">
              <Info className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-text-lg font-bold text-text-primary md:text-text-xl">Informações da versão</h2>
              <p className="text-text-sm text-text-muted">Detalhes da atualização atual do aplicativo</p>
            </div>
          </div>

          <div className="grid gap-space-3 md:grid-cols-3">
            <div className="rounded-radius-xl bg-surface-subtle/70 p-space-4">
              <div className="flex items-center gap-space-2 text-text-sm font-semibold text-text-muted">
                <Smartphone className="h-4 w-4 text-action-primary" />
                <span>Versão</span>
              </div>
              <div className="mt-space-2 text-text-lg font-bold text-text-primary">{appMeta.version}</div>
            </div>

            <div className="rounded-radius-xl bg-surface-subtle/70 p-space-4">
              <div className="flex items-center gap-space-2 text-text-sm font-semibold text-text-muted">
                <Tag className="h-4 w-4 text-action-primary" />
                <span>Codinome</span>
              </div>
              <div className="mt-space-2 text-text-lg font-bold text-text-primary">Atualização de Navegação e Localização</div>
            </div>

            <div className="rounded-radius-xl bg-surface-subtle/70 p-space-4">
              <div className="flex items-center gap-space-2 text-text-sm font-semibold text-text-muted">
                <CalendarDays className="h-4 w-4 text-action-primary" />
                <span>Data da atualização</span>
              </div>
              <div className="mt-space-2 text-text-lg font-bold text-text-primary">03/09/2026</div>
            </div>
          </div>
        </div>
      </Card>

      <Card className="border-border-subtle bg-white">
        <div className="space-y-space-4 p-space-5 md:p-space-6">
          <div className="flex items-center gap-space-3">
            <span className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-[#FFF1E2] text-[#B86A1A]">
              <Rocket className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-text-lg font-bold text-text-primary md:text-text-xl">Novidades desta versão</h2>
              <p className="text-text-sm text-text-muted">Principais melhorias entregues nesta atualização</p>
            </div>
          </div>

          <div className="space-y-space-3">
            {currentRelease.changes.map((item) => (
              <div key={item} className="flex items-start gap-space-3 rounded-radius-xl bg-surface-subtle/50 p-space-3">
                <CircleCheckBig className="mt-0.5 h-5 w-5 shrink-0 text-[#2F8F53]" />
                <span className="text-text-sm font-medium leading-relaxed text-text-primary md:text-text-base">{item}</span>
              </div>
            ))}
          </div>
        </div>
      </Card>

      <Card className="border-border-subtle bg-white">
        <div className="space-y-space-4 p-space-5 md:p-space-6">
          <div className="flex items-center gap-space-3">
            <span className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-[#FFF1E2] text-[#B86A1A]">
              <Rocket className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-text-lg font-bold text-text-primary md:text-text-xl">Histórico de versões</h2>
              <p className="text-text-sm text-text-muted">Registro das últimas atualizações do aplicativo</p>
            </div>
          </div>

          <div className="space-y-space-4">
            {versionHistory.map((release) => (
              <div key={`${release.version}-${release.date}`} className="rounded-radius-2xl border border-border-subtle bg-surface-subtle/40 p-space-4 md:p-space-5">
                <div className="flex flex-col gap-space-3 md:flex-row md:items-start md:justify-between">
                  <div>
                    <div className="text-text-lg font-bold text-text-primary">Versão {release.version}</div>
                    <div className="mt-space-1 text-text-sm font-medium text-text-secondary">{release.codename}</div>
                  </div>
                  <div className="inline-flex items-center gap-space-2 rounded-radius-full bg-white px-space-3 py-space-2 text-text-sm font-semibold text-text-muted">
                    <CalendarDays className="h-4 w-4 text-action-primary" />
                    <span>{release.date}</span>
                  </div>
                </div>

                <div className="mt-space-4 space-y-space-3">
                  {release.changes.map((item) => (
                    <div key={`${release.version}-${item}`} className="flex items-start gap-space-3">
                      <CircleCheckBig className="mt-0.5 h-5 w-5 shrink-0 text-[#2F8F53]" />
                      <span className="text-text-sm leading-relaxed text-text-primary md:text-text-base">{item}</span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      </Card>

      <Card className="border-border-subtle bg-white">
        <div className="space-y-space-4 p-space-5 md:p-space-6">
          <div className="flex items-center gap-space-3">
            <span className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-[#FFF1E2] text-[#B86A1A]">
              <UserRound className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-text-lg font-bold text-text-primary md:text-text-xl">Desenvolvimento</h2>
              <p className="text-text-sm text-text-muted">Responsável pelo desenvolvimento do aplicativo</p>
            </div>
          </div>

          <div className="rounded-radius-xl bg-surface-subtle/70 p-space-4">
            <div className="text-text-sm font-semibold text-text-muted">Desenvolvido por</div>
            <div className="mt-space-2 text-text-xl font-bold text-text-primary">{appMeta.developer.name}</div>
          </div>
        </div>
      </Card>

      <Card className="border-border-subtle bg-white">
        <div className="space-y-space-4 p-space-5 md:p-space-6">
          <div className="flex items-center gap-space-3">
            <span className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-[#FFF1E2] text-[#B86A1A]">
              <ShieldCheck className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-text-lg font-bold text-text-primary md:text-text-xl">Direitos</h2>
              <p className="text-text-sm text-text-muted">Informações institucionais e de titularidade</p>
            </div>
          </div>

          <div className="flex items-start gap-space-3 rounded-radius-xl bg-surface-subtle/70 p-space-4">
            <Copyright className="mt-0.5 h-5 w-5 shrink-0 text-action-primary" />
            <div className="space-y-space-1">
              <div className="text-text-base font-bold text-text-primary">© 2026 {appMeta.name}</div>
              <div className="text-text-sm text-text-secondary">Todos os direitos reservados.</div>
            </div>
          </div>
        </div>
      </Card>
    </AppInstitutionalShell>
  );
}

function FacebookIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="h-5 w-5 fill-current">
      <path d="M24 12.073C24 5.405 18.627 0 12 0S0 5.405 0 12.073C0 18.099 4.388 23.094 10.125 24v-8.438H7.078v-3.49h3.047V9.412c0-3.031 1.792-4.707 4.533-4.707 1.313 0 2.686.236 2.686.236v2.977H15.83c-1.49 0-1.955.931-1.955 1.887v2.267h3.328l-.532 3.49h-2.796V24C19.612 23.094 24 18.099 24 12.073Z" />
    </svg>
  );
}

function InstagramIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="h-5 w-5 fill-current">
      <path d="M7.75 2C4.574 2 2 4.574 2 7.75v8.5C2 19.426 4.574 22 7.75 22h8.5C19.426 22 22 19.426 22 16.25v-8.5C22 4.574 19.426 2 16.25 2h-8.5Zm0 1.8h8.5a3.95 3.95 0 0 1 3.95 3.95v8.5a3.95 3.95 0 0 1-3.95 3.95h-8.5a3.95 3.95 0 0 1-3.95-3.95v-8.5A3.95 3.95 0 0 1 7.75 3.8Zm9.2 1.35a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 0 0 0-2.2ZM12 6.6A5.4 5.4 0 1 0 17.4 12 5.406 5.406 0 0 0 12 6.6Zm0 1.8A3.6 3.6 0 1 1 8.4 12 3.605 3.605 0 0 1 12 8.4Z" />
    </svg>
  );
}

function UserAppLayout() {
  const menuTransitionMs = 220;
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuMounted, setMenuMounted] = useState(false);
  const [institutionalOpen, setInstitutionalOpen] = useState(false);
  const hideBottomNav = location.pathname.startsWith("/app/business/");

  // PACOTE 2C.1 — Preserva município/bairro nos links internos do app. A
  // seleção vem da URL atual e, na ausência dela, da preferência memorizada.
  const territory = useMemo<TerritorySelection>(() => {
    const fromUrl = readTerritorySelection(new URLSearchParams(location.search));
    if (fromUrl.municipality || fromUrl.neighborhood) return fromUrl;
    return readStoredTerritory() ?? EMPTY_TERRITORY;
  }, [location.search]);
  const territoryQuery = useMemo(() => buildTerritorySearch(territory), [territory]);
  const withTerritory = (path: string) => {
    if (!territoryQuery) return path;
    return `${path}${path.includes("?") ? "&" : "?"}${territoryQuery}`;
  };
  const appSearchParams = new URLSearchParams(location.search);
  const favoritesOnly = appSearchParams.get("favorites") === "1";
  const hasCategoryFilter = appSearchParams.has("category");

  useEffect(() => {
    setMenuOpen(false);
  }, [location.pathname, location.search, location.hash]);

  useEffect(() => {
    if (menuOpen) {
      setMenuMounted(true);
      return undefined;
    }

    const timer = window.setTimeout(() => {
      setMenuMounted(false);
    }, menuTransitionMs);

    return () => window.clearTimeout(timer);
  }, [menuOpen, menuTransitionMs]);

  const menuLinks = [
    // PACOTE 11 — "Início" retorna à tela principal do bairro atual (não à busca).
    { label: "Início", to: withTerritory("/app/inicio"), path: "/app/inicio", icon: HomeIcon },
    { label: "Categorias", to: withTerritory("/app/lista"), path: "/app/lista", icon: Grid2x2 },
    { label: "Favoritos", to: withTerritory("/app/lista?favorites=1"), path: "/app/lista", icon: Heart },
    { label: "Mapa", to: withTerritory("/app/mapa"), path: "/app/mapa", icon: MapPinned },
    { label: "Próximos", to: withTerritory("/app/proximos"), path: "/app/proximos", icon: LocateFixed },
  ];

  const institutionalLinks = [
    { label: "Sobre o Aplicativo", to: "/app/sobre" },
    { label: "Política de Privacidade", to: "/app/politica-de-privacidade" },
    { label: "Termos de Serviço", to: "/app/termos-de-uso" },
    { label: "Contatos do Desenvolvedor", to: "/app/contato-desenvolvedor" },
  ];

  const socialLinks = [
    {
      label: "Facebook",
      href: "https://www.facebook.com/share/1G73y4p7yT/",
      Icon: FacebookIcon,
    },
    {
      label: "Instagram",
      href: "https://www.instagram.com/temakinobairro/",
      Icon: InstagramIcon,
    },
  ];

  const isInstitutionalActive = institutionalLinks.some((item) => item.to === location.pathname);

  useEffect(() => {
    if (isInstitutionalActive) {
      setInstitutionalOpen(true);
    }
  }, [isInstitutionalActive]);

  const bottomNavLinks = [
    {
      // PACOTE 11 — "Início" retorna à tela principal do bairro atual.
      label: "Início",
      to: withTerritory("/app/inicio"),
      icon: HomeIcon,
      isActive: location.pathname === "/app/inicio",
    },
    {
      label: "Categorias",
      to: withTerritory("/app/lista"),
      icon: Grid2x2,
      isActive: location.pathname === "/app/lista" && hasCategoryFilter,
    },
    {
      label: "Favoritos",
      to: withTerritory("/app/lista?favorites=1"),
      icon: Heart,
      isActive: location.pathname === "/app/lista" && favoritesOnly,
    },
    { label: "Mapa", to: withTerritory("/app/mapa"), icon: MapPinned, isActive: location.pathname === "/app/mapa" },
    { label: "Próximos", to: withTerritory("/app/proximos"), icon: LocateFixed, isActive: location.pathname === "/app/proximos" },
  ];

  return (
    <div className="min-h-[100dvh] bg-surface-page">
      <header
        className="fixed inset-x-0 top-0 z-[60] border-b border-border-default bg-white shadow-sm"
        style={{ paddingTop: "env(safe-area-inset-top, 0px)" }}
      >
        <div className="container mx-auto flex h-16 items-center justify-between px-space-4">
          <Link to={withTerritory("/app/inicio")} className="flex min-w-0 items-center gap-space-3">
            <img src={appLogo} alt="Tem Aki no Bairro" className="h-9 w-auto max-w-[132px] object-contain sm:h-10 sm:max-w-[180px]" />
          </Link>
          <div className="flex items-center gap-space-2">
            {location.pathname !== "/app/bairro" && (
              <Link
                to={withTerritory("/app/bairro")}
                className="inline-flex h-10 items-center gap-space-1 rounded-radius-xl border border-border-subtle bg-surface-subtle px-space-2 text-[0.72rem] font-semibold text-[#B86A1A] sm:h-11 sm:gap-space-2 sm:px-space-3 sm:text-text-sm"
                title="Trocar de bairro"
                aria-label="Trocar de bairro"
              >
                <MapPin className="h-4 w-4 shrink-0" />
                <span className="whitespace-nowrap">Trocar de bairro</span>
              </Link>
            )}
            <button
              type="button"
              onClick={() => setMenuOpen(true)}
              className="inline-flex h-11 w-11 items-center justify-center rounded-radius-xl border border-border-subtle bg-surface-subtle text-text-primary"
              aria-label="Abrir menu"
            >
              <Menu className="h-5 w-5" />
            </button>
          </div>
        </div>
      </header>
      <main
        style={{
          paddingTop: "calc(4rem + env(safe-area-inset-top, 0px))",
          paddingBottom: hideBottomNav ? undefined : "calc(6rem + env(safe-area-inset-bottom, 0px))",
        }}
      >
        <Outlet />
      </main>

      {!hideBottomNav && (
        <nav
          className="fixed inset-x-0 bottom-0 z-[55] border-t border-[#EADCCB] bg-white shadow-[0_-10px_30px_rgba(15,23,42,0.08)]"
          style={{ paddingBottom: "env(safe-area-inset-bottom, 0px)" }}
        >
          <div className="container mx-auto grid h-[78px] grid-cols-5 px-space-2">
            {bottomNavLinks.map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.label}
                  to={item.to}
                  className="flex flex-col items-center justify-center gap-1 text-center"
                >
                  <span
                    className={`flex h-9 w-9 items-center justify-center rounded-full transition-colors ${item.isActive ? "bg-[#FFF1E2] text-[#B86A1A]" : "text-text-muted"
                      }`}
                  >
                    <Icon className="h-5 w-5" />
                  </span>
                  <span className={`text-[11px] font-semibold ${item.isActive ? "text-[#B86A1A]" : "text-text-muted"}`}>
                    {item.label}
                  </span>
                </Link>
              );
            })}
          </div>
        </nav>
      )}

      {menuMounted && (
        <div className={`fixed inset-0 z-[70] ${menuOpen ? "" : "pointer-events-none"}`}>
          <button
            type="button"
            className={`absolute inset-0 bg-black transition-opacity duration-200 ${menuOpen ? "opacity-40" : "opacity-0"}`}
            onClick={() => setMenuOpen(false)}
            aria-label="Fechar menu"
          />
          <aside
            className={`absolute right-0 top-0 h-full w-[88%] max-w-sm overflow-y-auto border-l border-border-subtle bg-surface-card p-space-5 shadow-2xl transition-transform duration-200 ${menuOpen ? "translate-x-0" : "translate-x-full"}`}
          >
            <div className="flex items-center justify-between gap-space-3">
              <div className="flex items-center gap-space-3">
                <img src={appLogo} alt="Tem Aki no Bairro" className="h-11 w-auto max-w-[170px] object-contain" />
                <div>
                  <div className="text-text-sm font-bold text-text-primary">Menu do aplicativo</div>
                  <div className="text-text-xs text-text-muted">
                    {territory.municipality ? "Território selecionado" : "Escolha seu bairro"}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMenuOpen(false)}
                className="inline-flex h-11 w-11 items-center justify-center rounded-radius-full text-text-muted"
                aria-label="Fechar menu"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <nav className="mt-space-6 space-y-space-2">
              {menuLinks.map((item) => {
                const Icon = item.icon;
                const isActive = location.pathname === item.path;

                return (
                  <Link
                    key={item.label}
                    to={item.to}
                    className={`flex items-center gap-space-3 rounded-radius-xl px-space-3 py-space-3 text-[1.125rem] font-medium leading-snug transition-colors ${isActive ? "bg-[#FFF4E7] text-[#8E5316]" : "text-text-primary hover:bg-surface-subtle"
                      }`}
                  >
                    <Icon className="h-5 w-5 text-action-primary" />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>

            <div className="mt-space-5 rounded-radius-2xl border border-border-subtle bg-surface-subtle/50">
              <button
                type="button"
                onClick={() => setInstitutionalOpen((prev) => !prev)}
                className="flex w-full items-center justify-between gap-space-3 px-space-4 py-space-4 text-left"
              >
                <div>
                  <div className="text-base font-bold text-text-primary">Institucional</div>
                  <div className="text-text-xs text-text-muted">Informações oficiais do app</div>
                </div>
                <ChevronDown className={`h-5 w-5 text-action-primary transition-transform ${institutionalOpen ? "rotate-180" : ""}`} />
              </button>

              {institutionalOpen && (
                <div className="border-t border-border-subtle px-space-3 py-space-3">
                  <div className="space-y-space-1">
                    {institutionalLinks.map((item) => (
                      <Link
                        key={item.label}
                        to={item.to}
                        className={`flex items-center rounded-radius-xl px-space-3 py-space-3 text-text-sm font-medium transition-colors ${item.to === location.pathname ? "bg-white text-[#8E5316]" : "text-text-primary hover:bg-white"
                          }`}
                      >
                        {item.label}
                      </Link>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="mt-space-3 rounded-radius-2xl border border-border-subtle bg-surface-subtle/50 p-space-4">
              <div className="text-text-xs font-bold uppercase tracking-wide text-action-primary">Redes Sociais</div>
              <div className="mt-space-3 space-y-space-2">
                {socialLinks.map((item) => {
                  const Icon = item.Icon;

                  return (
                    <a
                      key={item.label}
                      href={item.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="group flex items-center gap-space-3 rounded-radius-lg border border-border-subtle border-b-4 bg-white px-space-3 py-space-3 text-text-sm font-medium text-text-primary shadow-[0_4px_0_0_#DCC9B2] transition-all duration-150 hover:translate-y-[1px] hover:border-b-[3px] hover:shadow-[0_3px_0_0_#DCC9B2] active:translate-y-[3px] active:border-b-2 active:shadow-[0_1px_0_0_#DCC9B2]"
                    >
                      <span className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-[#FFF1E2] text-[#B86A1A] shadow-[0_3px_0_0_#E7C9A4] transition-all duration-150 group-hover:translate-y-[1px] group-hover:shadow-[0_2px_0_0_#E7C9A4] group-active:translate-y-[2px] group-active:shadow-[0_1px_0_0_#E7C9A4]">
                        <Icon />
                      </span>
                      <span>{item.label}</span>
                    </a>
                  );
                })}
              </div>
            </div>

          </aside>
        </div>
      )}
    </div>
  );
}

function AppRoutes() {
  return (
    <Routes>
      <Route element={<MainLayout />}>
        <Route index element={<Navigate to="/bairro" replace />} />
        <Route path="inicio" element={<Home />} />
        <Route path="bairro" element={<TerritoryEntry variant="site" />} />
        <Route path="directory" element={<Directory />} />
        <Route path="business/:id" element={<BusinessDetails />} />
        <Route path="map" element={<Geolocation />} />
        <Route path="about" element={<About />} />
        <Route path="download" element={<Download />} />
        <Route path="instalar" element={<Download />} />
        <Route path="login" element={<Login />} />
        <Route path="favorites" element={<PrivateRoute><MyFavorites /></PrivateRoute>} />
        <Route path="profile" element={<PrivateRoute><Profile /></PrivateRoute>} />
        <Route path="owner/dashboard" element={<PrivateRoute><OwnerDashboard /></PrivateRoute>} />
        <Route path="developer-contacts" element={<DeveloperContactsPage />} />
        <Route path="privacy-policy" element={<StaticTextPage document={privacyPolicyDocument} />} />
        <Route path="politica-de-privacidade" element={<StaticTextPage document={privacyPolicyDocument} />} />
        <Route path="terms-of-use" element={<StaticTextPage document={termsOfServiceDocument} />} />
      </Route>

      <Route path="relatorio-compartilhado/:token" element={<SharedReport />} />

      <Route path="financeiro/:token" element={<BillingEntry />} />
      <Route path="financeiro" element={<BillingAssociate />} />

      <Route path="app" element={<UserAppLayout />}>
        <Route index element={<Navigate to="/app/bairro" replace />} />
        <Route path="inicio" element={<AppHome />} />
        <Route path="bairro" element={<TerritoryEntry variant="app" />} />
        <Route path="categorias" element={<Navigate to="/app/lista" replace />} />
        <Route path="favoritos" element={<Navigate to="/app/lista?favorites=1" replace />} />
        <Route path="lista" element={<AppDirectory />} />
        <Route path="mapa" element={<Geolocation />} />
        <Route path="proximos" element={<AppNearby />} />
        <Route path="sobre" element={<AppAboutPage />} />
        <Route path="politica-de-privacidade" element={<AppStaticTextPage document={privacyPolicyDocument} />} />
        <Route path="termos-de-uso" element={<AppStaticTextPage document={termsOfServiceDocument} />} />
        <Route path="contato-desenvolvedor" element={<AppDeveloperContactsPage />} />
        <Route path="business/:id" element={<AppBusinessDetails />} />
      </Route>

      <Route path="admin" element={<PrivateRoute role="admin"><AdminLayout /></PrivateRoute>}>
        <Route index element={<Dashboard />} />
        <Route path="statistics" element={<Statistics />} />
        <Route path="businesses" element={<BusinessList />} />
        <Route path="businesses/new" element={<BusinessForm />} />
        <Route path="businesses/edit/:id" element={<BusinessForm />} />
        <Route path="businesses/gallery/:id" element={<BusinessGallery />} />
        <Route path="categories" element={<CategoryList />} />
        <Route path="subcategories" element={<SubcategoryList />} />
        <Route path="reviews" element={<ReviewList />} />
        <Route path="billing" element={<BillingManagement />} />
        <Route path="billing-links" element={<BillingLinks />} />
      </Route>
    </Routes>
  );
}

export default function App() {
  return (
    <Router>
      <AuthProvider>
        <OfflineNotice />
        <ScrollToTop />
        <AppRoutes />
      </AuthProvider>
    </Router>
  );
}
