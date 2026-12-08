import { useCallback, useEffect, useState } from 'react';
import { api, ApiError, setUnauthorizedHandler } from './api';
import type { Cached, Indicators, MarketStatus, User } from './types';
import { linkProps, navigate, useRoute } from './router';
import { Shell } from './components/Shell';
import { Spinner, useToast } from './components/ui';
import { Guide, type GuidePage } from './components/Guide';
import { Logo } from './components/Logo';
import { AuthPage } from './pages/Auth';
import { HomePage } from './pages/Home';
import { SimulatorsPage } from './pages/Simulators';
import { PortfolioPage } from './pages/PortfolioPage';
import { AssetPage } from './pages/AssetPage';

export function App() {
  const route = useRoute();
  const toast = useToast();
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [bootError, setBootError] = useState<string | null>(null);
  const [indicators, setIndicators] = useState<Cached<Indicators> | null>(null);
  const [status, setStatus] = useState<MarketStatus | null>(null);

  // 401 = não logado (vai para o login); qualquer outro erro = servidor indisponível.
  const boot = useCallback(() => {
    setBootError(null);
    api.me().then(
      (r) => setUser(r.user),
      (e) => (e instanceof ApiError && e.status === 401 ? setUser(null) : setBootError(e.message)),
    );
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setUser(null);
      toast('Sua sessão expirou. Entre novamente.', 'error');
    });
    boot();
    // Taxas e status são públicos: aparecem já na tela de entrada.
    api.indicators().then(setIndicators, () => {});
    api.status().then(setStatus, () => {});
  }, [toast, boot]);

  if (bootError)
    return (
      <div className="boot">
        <div className="boot-error">
          <h1>Não foi possível falar com o servidor</h1>
          <p className="muted">{bootError}</p>
          <button className="btn btn-primary" onClick={boot}>Tentar de novo</button>
        </div>
      </div>
    );
  if (user === undefined) return <div className="boot"><Logo /><Spinner /></div>;
  if (user === null) return <AuthPage onAuth={setUser} indicators={indicators} />;

  const logout = async (everywhere: boolean) => {
    await (everywhere ? api.logoutAll() : api.logout()).catch(() => {});
    setUser(null);
    navigate('/');
  };

  const guidePage: GuidePage | null =
    route.name === 'home' ? 'home' : route.name === 'simulators' ? 'simulators' : route.name === 'portfolio' ? 'portfolio' : route.name === 'asset' ? 'asset' : null;
  // A chave muda a cada rota: a página nova entra com animação.
  const routeKey = route.name === 'asset' ? `asset-${route.symbol}` : route.name === 'simulators' ? `sim-${route.tab}` : route.name;
  return (
    <Shell user={user} route={route} indicators={indicators} onLogout={logout}>
      <div className="route" key={routeKey}>
        {route.name === 'home' && <HomePage user={user} indicators={indicators} />}
        {route.name === 'simulators' && <SimulatorsPage tab={route.tab} indicators={indicators} />}
        {route.name === 'portfolio' && <PortfolioPage status={status} />}
        {route.name === 'asset' && <AssetPage symbol={route.symbol} status={status} />}
        {route.name === 'notFound' && (
          <div className="page">
            <h1 className="page-title">Página não encontrada</h1>
            <p><a {...linkProps('/')}>Voltar para o painel</a></p>
          </div>
        )}
      </div>
      <Guide userId={user.id} page={guidePage} />
    </Shell>
  );
}
