import { Link, Outlet, useLocation, useNavigate } from "react-router-dom";
import { BarChart3, LayoutDashboard, Store, Grid, MessageSquare, LogOut, Menu, X, ListTree, Wallet, Receipt } from "lucide-react";
import { useState } from "react";
import { Button } from "../components/ui/Button";
import { useAuth } from "../contexts/AuthContext";
import { appLogo } from "../config/branding";

export function AdminLayout() {
    const { pathname } = useLocation();
    const navigate = useNavigate();
    const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
    const { logout } = useAuth();

    const navItems = [
        { path: "/admin", label: "Dashboard", icon: LayoutDashboard },
        { path: "/admin/statistics", label: "Estatísticas", icon: BarChart3 },
        { path: "/admin/businesses", label: "Negócios", icon: Store },
        { path: "/admin/categories", label: "Categorias", icon: Grid },
        { path: "/admin/subcategories", label: "Subcategorias", icon: ListTree },
        { path: "/admin/reviews", label: "Avaliações", icon: MessageSquare },
        { path: "/admin/billing", label: "Mensalidades", icon: Receipt },
        { path: "/admin/billing-links", label: "Links financeiros", icon: Wallet },
    ];

    const toggleMenu = () => setIsMobileMenuOpen(!isMobileMenuOpen);

    return (
        <div className="flex h-screen bg-surface-page print:block print:h-auto">
            {isMobileMenuOpen && (
                <div className="fixed inset-0 bg-black/50 z-40 md:hidden" onClick={toggleMenu}></div>
            )}

            <aside className={`fixed md:static inset-y-0 left-0 z-50 w-64 bg-surface-card border-r border-border-subtle shadow-card transform ${isMobileMenuOpen ? "translate-x-0" : "-translate-x-full"} md:translate-x-0 transition-transform duration-300 ease-in-out print:hidden`}>
                <div className="h-full flex flex-col">
                    <div className="p-space-6 border-b border-border-subtle flex justify-between items-center gap-space-3">
                        <Link to="/" className="min-w-0">
                            <img src={appLogo} alt="Tem Aki no Bairro" className="h-10 w-auto max-w-[170px] object-contain" />
                            <div className="mt-space-2 text-text-xs font-semibold uppercase tracking-wide text-action-primary">Painel Admin</div>
                        </Link>
                        <button onClick={toggleMenu} className="md:hidden text-text-muted">
                            <X className="h-6 w-6" />
                        </button>
                    </div>

                    <nav className="flex-1 p-4 space-y-2 overflow-y-auto">
                        {navItems.map((item) => {
                            const Icon = item.icon;
                            const isActive = item.path === "/admin"
                                ? pathname === "/admin"
                                : pathname.startsWith(item.path);

                            return (
                                <Link
                                    key={item.path}
                                    to={item.path}
                                    onClick={() => setIsMobileMenuOpen(false)}
                                    className={`flex items-center gap-3 px-4 py-3 rounded-radius-lg transition-colors ${isActive
                                        ? "bg-action-primary/10 text-action-primary font-medium"
                                        : "text-text-secondary hover:bg-surface-subtle hover:text-text-primary"
                                        }`}
                                >
                                    <Icon className="h-5 w-5" />
                                    {item.label}
                                </Link>
                            );
                        })}
                    </nav>

                    <div className="p-4 border-t border-border-subtle">
                        <Button
                            variant="ghost"
                            className="w-full justify-start text-status-error hover:text-status-error hover:bg-status-error/10 gap-3"
                            onClick={() => {
                                logout();
                                navigate("/login", { replace: true });
                            }}
                        >
                            <LogOut className="h-5 w-5" />
                            Sair
                        </Button>
                    </div>
                </div>
            </aside>

            <main className="flex-1 flex flex-col min-h-0 overflow-hidden print:block print:h-auto print:overflow-visible">
                <header className="md:hidden bg-surface-card shadow-card p-4 flex items-center gap-4 border-b border-border-subtle print:hidden">
                    <button onClick={toggleMenu} className="text-text-muted">
                        <Menu className="h-6 w-6" />
                    </button>
                    <img src={appLogo} alt="Tem Aki no Bairro" className="h-8 w-auto max-w-[140px] object-contain" />
                </header>

                <div className="flex-1 overflow-auto p-4 md:p-8 print:overflow-visible print:p-0">
                    <Outlet />
                </div>
            </main>
        </div>
    );
}
