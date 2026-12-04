import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  HashRouter,
  Link,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from 'react-router-dom';
import { api, clearToken, gatewayUrl, getToken, setToken, takeNotice } from './api.js';

const PAGE_LIMIT = 20;
const CHART_COLORS = ['#4867e8', '#13a589', '#f39b45', '#d65777', '#805ad5', '#3581bd'];

function ProtectedRoute({ children }) {
  return getToken() ? children : <Navigate to="/login" replace />;
}

function AppLayout({ children }) {
  const location = useLocation();
  const showNav = location.pathname !== '/login' && location.pathname !== '/register';

  return (
    <div className="app-shell">
      {showNav && (
        <nav className="top-nav">
          <Link className="brand" to="/dashboard">Enlaces</Link>
          <div className="nav-links">
            <Link to="/dashboard">Mis enlaces</Link>
            <Link to="/campaigns">Campañas</Link>
          </div>
        </nav>
      )}
      <main className={showNav ? 'page-container' : 'auth-container'}>{children}</main>
      <footer>Acortador de enlaces · Analítica de campañas</footer>
    </div>
  );
}

function AuthPage({ mode }) {
  const isRegister = mode === 'register';
  const navigate = useNavigate();
  const location = useLocation();
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const nextNotice = takeNotice() || location.state?.notice;
    if (nextNotice) setNotice(nextNotice);
  }, [location.key, location.state]);

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');
    setBusy(true);
    const form = new FormData(event.currentTarget);
    const email = String(form.get('email')).trim();
    const password = String(form.get('password'));

    try {
      if (isRegister) {
        await api.register({ email, password });
      }
      const { token } = await api.login({ email, password });
      setToken(token);
      navigate('/dashboard', { replace: true });
    } catch (requestError) {
      setError(requestError.message || 'No se pudo completar la solicitud.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="auth-card card">
      <div className="eyebrow">ACORTADOR DE URL</div>
      <h1>{isRegister ? 'Crea tu cuenta' : 'Bienvenido de nuevo'}</h1>
      <p className="muted">
        {isRegister ? 'Regístrate para administrar tus enlaces y campañas.' : 'Inicia sesión para continuar.'}
      </p>
      {notice && <div className="notice" role="status">{notice}</div>}
      {error && <ErrorMessage message={error} />}
      <form className="form-stack" onSubmit={handleSubmit}>
        <label>
          Correo electrónico
          <input name="email" type="email" autoComplete="email" required maxLength="254" />
        </label>
        <label>
          Contraseña
          <input
            name="password"
            type="password"
            autoComplete={isRegister ? 'new-password' : 'current-password'}
            minLength="8"
            required
          />
          {isRegister && <span className="field-hint">Debe tener al menos 8 caracteres.</span>}
        </label>
        <button className="button primary full-width" type="submit" disabled={busy}>
          {busy ? 'Procesando…' : isRegister ? 'Crear cuenta' : 'Iniciar sesión'}
        </button>
      </form>
      <p className="auth-switch">
        {isRegister ? '¿Ya tienes una cuenta?' : '¿Aún no tienes cuenta?'}{' '}
        <Link to={isRegister ? '/login' : '/register'}>
          {isRegister ? 'Inicia sesión' : 'Regístrate'}
        </Link>
      </p>
    </section>
  );
}

function ErrorMessage({ message }) {
  return <div className="alert error" role="alert">{message}</div>;
}

function Loading({ children = 'Cargando…' }) {
  return <div className="state-box" role="status">{children}</div>;
}

function Dashboard() {
  const navigate = useNavigate();
  const [user, setUser] = useState(null);
  const [links, setLinks] = useState([]);
  const [offset, setOffset] = useState(0);
  const [loadingUser, setLoadingUser] = useState(true);
  const [loadingLinks, setLoadingLinks] = useState(true);
  const [pageError, setPageError] = useState('');
  const [createError, setCreateError] = useState('');
  const [created, setCreated] = useState(null);
  const [busy, setBusy] = useState(false);
  const [copyMessage, setCopyMessage] = useState('');
  const [confirmDelete, setConfirmDelete] = useState('');

  const loadLinks = useCallback(async (nextOffset) => {
    setLoadingLinks(true);
    setPageError('');
    try {
      const result = await api.listLinks({ limit: PAGE_LIMIT, offset: nextOffset });
      setLinks(result.links);
      setOffset(nextOffset);
    } catch (error) {
      setPageError(error.message);
    } finally {
      setLoadingLinks(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    api.me()
      .then((result) => {
        if (active) setUser(result);
      })
      .catch((error) => {
        if (active) setPageError(error.message);
      })
      .finally(() => {
        if (active) setLoadingUser(false);
      });
    loadLinks(0);
    return () => { active = false; };
  }, []);

  async function handleCreate(event) {
    event.preventDefault();
    setCreateError('');
    setCreated(null);
    setBusy(true);
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const url = String(form.get('url')).trim();
    const campaign = String(form.get('campaign')).trim();
    const ttlInput = String(form.get('ttlSeconds')).trim();

    try {
      const parsedUrl = new URL(url);
      if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
        throw new Error('La URL debe comenzar con http:// o https://.');
      }
      const data = { url };
      if (campaign) data.campaign = campaign;
      if (ttlInput) {
        const ttlSeconds = Number(ttlInput);
        if (!Number.isInteger(ttlSeconds) || ttlSeconds <= 0) {
          throw new Error('El TTL debe ser un número entero positivo.');
        }
        data.ttlSeconds = ttlSeconds;
      }
      const result = await api.createLink(data);
      setCreated(result);
      formElement.reset();
      await loadLinks(0);
    } catch (error) {
      setCreateError(error.message || 'No se pudo crear el enlace.');
    } finally {
      setBusy(false);
    }
  }

  async function copyUrl(url) {
    try {
      await navigator.clipboard.writeText(url);
      setCopyMessage('Enlace copiado.');
    } catch {
      setCopyMessage('No se pudo copiar. Comprueba los permisos del navegador.');
    }
  }

  async function toggleLink(link) {
    setPageError('');
    try {
      const updated = await api.updateLink(link.code, !link.active);
      setLinks((current) => current.map((item) => item.code === link.code ? updated : item));
    } catch (error) {
      setPageError(error.message);
    }
  }

  async function deleteLink(code) {
    setPageError('');
    try {
      await api.deleteLink(code);
      setConfirmDelete('');
      await loadLinks(offset);
    } catch (error) {
      setPageError(error.message);
    }
  }

  function logout() {
    clearToken();
    navigate('/login', { replace: true });
  }

  function shortUrl(code) {
    return `${gatewayUrl}/${encodeURIComponent(code)}`;
  }

  return (
    <>
      <header className="page-heading dashboard-heading">
        <div>
          <div className="eyebrow">PANEL DE CONTROL</div>
          <h1>Mis enlaces</h1>
        </div>
        <div className="user-summary">
          {loadingUser ? <span className="muted">Cargando perfil…</span> : user && (
            <>
              <span className="user-email">{user.email}</span>
              <span className={`plan-badge ${user.plan === 'premium' ? 'premium' : ''}`}>{user.plan}</span>
            </>
          )}
          <button className="button secondary" onClick={logout}>Cerrar sesión</button>
        </div>
      </header>

      {pageError && <ErrorMessage message={pageError} />}
      {!loadingUser && !user && !pageError && <ErrorMessage message="No se pudo cargar tu perfil." />}

      <section className="card create-card">
        <div className="section-title">
          <div>
            <div className="eyebrow">NUEVO</div>
            <h2>Crear enlace</h2>
          </div>
          <span className="section-icon" aria-hidden="true">↗</span>
        </div>
        {createError && <ErrorMessage message={createError} />}
        <form className="create-form" onSubmit={handleCreate}>
          <label className="url-field">
            URL larga
            <input name="url" type="url" placeholder="https://ejemplo.com/mi-campana" required />
          </label>
          <label>
            Campaña <span className="optional">(opcional)</span>
            <input name="campaign" maxLength="200" placeholder="Campaña de verano" />
          </label>
          <label>
            TTL en segundos <span className="optional">(opcional)</span>
            <input name="ttlSeconds" type="number" min="1" step="1" placeholder="Sin especificar" />
          </label>
          <button className="button primary create-button" type="submit" disabled={busy}>
            {busy ? 'Creando…' : 'Crear enlace'}
          </button>
        </form>
        {created && (
          <div className="created-link">
            <div>
              <span className="field-hint">Tu nuevo enlace</span>
              <a href={created.shortUrl} target="_blank" rel="noreferrer">{created.shortUrl}</a>
            </div>
            <button className="button secondary" onClick={() => copyUrl(created.shortUrl)}>Copiar</button>
          </div>
        )}
      </section>

      <section className="card links-card">
        <div className="section-title">
          <div>
            <div className="eyebrow">GESTIÓN</div>
            <h2>Enlaces guardados</h2>
          </div>
          <span className="muted">Página {Math.floor(offset / PAGE_LIMIT) + 1}</span>
        </div>
        {copyMessage && <p className="inline-status" role="status">{copyMessage}</p>}
        {loadingLinks ? <Loading /> : links.length === 0 ? (
          <div className="empty-state">
            <div className="empty-icon">↗</div>
            <h3>Aún no hay enlaces en esta página</h3>
            <p className="muted">{offset > 0 ? 'Vuelve a una página anterior.' : 'Crea tu primer enlace para comenzar.'}</p>
          </div>
        ) : (
          <>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Código</th>
                    <th>URL larga</th>
                    <th>Campaña</th>
                    <th>Estado</th>
                    <th>Expira</th>
                    <th>Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {links.map((link) => (
                    <tr key={link.code}>
                      <td><code>{link.code}</code></td>
                      <td className="long-url" title={link.longUrl}>{link.longUrl}</td>
                      <td>{link.campaign || <span className="muted">—</span>}</td>
                      <td><span className={`status-badge ${link.active ? 'active' : 'inactive'}`}>
                        {link.active ? 'Activo' : 'Inactivo'}
                      </span></td>
                      <td>{link.expiresAt ? new Date(link.expiresAt).toLocaleString() : 'Nunca'}</td>
                      <td>
                        <div className="table-actions">
                          <a className="text-button" href={shortUrl(link.code)} target="_blank" rel="noreferrer">Abrir</a>
                          <button className="text-button" onClick={() => copyUrl(shortUrl(link.code))}>Copiar</button>
                          <Link className="text-button" to={`/links/${encodeURIComponent(link.code)}`}>Estadísticas</Link>
                          <button className="text-button" onClick={() => toggleLink(link)}>
                            {link.active ? 'Desactivar' : 'Activar'}
                          </button>
                          {confirmDelete === link.code ? (
                            <span className="delete-confirm">
                              ¿Eliminar?
                              <button className="text-button danger-text" onClick={() => deleteLink(link.code)}>Sí</button>
                              <button className="text-button" onClick={() => setConfirmDelete('')}>No</button>
                            </span>
                          ) : (
                            <button className="text-button danger-text" onClick={() => setConfirmDelete(link.code)}>Eliminar</button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="pagination">
              <button
                className="button secondary"
                disabled={offset === 0 || loadingLinks}
                onClick={() => loadLinks(Math.max(0, offset - PAGE_LIMIT))}
              >
                Anterior
              </button>
              <span className="muted">{links.length} enlace(s) en esta página</span>
              <button
                className="button secondary"
                disabled={links.length < PAGE_LIMIT || loadingLinks}
                onClick={() => loadLinks(offset + PAGE_LIMIT)}
              >
                Siguiente
              </button>
            </div>
          </>
        )}
      </section>
    </>
  );
}

function useElapsedSeconds(updatedAt) {
  const [, setTick] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => setTick((tick) => tick + 1), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return updatedAt ? Math.max(0, Math.floor((Date.now() - updatedAt) / 1000)) : null;
}

function StatsCharts({ data }) {
  const byDay = data.byDay.map((item) => ({
    ...item,
    label: new Date(`${item.date}T00:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
  }));
  return (
    <div className="charts-grid">
      <ChartCard title="Clics por día" className="wide-chart">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={byDay} margin={{ top: 8, right: 12, left: -18, bottom: 4 }}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} />
            <XAxis dataKey="label" tick={{ fontSize: 11 }} />
            <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
            <Tooltip />
            <Bar dataKey="clicks" name="Clics" fill="#4867e8" radius={[5, 5, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </ChartCard>
      <BreakdownChart title="Por país" values={data.byCountry} />
      <BreakdownChart title="Por dispositivo" values={data.byDevice} />
    </div>
  );
}

function ChartCard({ title, children, className = '' }) {
  return (
    <section className={`card chart-card ${className}`}>
      <h3>{title}</h3>
      {children}
    </section>
  );
}

function BreakdownChart({ title, values }) {
  const entries = Object.entries(values).map(([name, clicks]) => ({ name, clicks }));
  return (
    <ChartCard title={title}>
      {entries.length === 0 ? <p className="chart-empty">Sin datos todavía.</p> : (
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={entries} dataKey="clicks" nameKey="name" cx="50%" cy="50%" outerRadius="72%" label>
              {entries.map((entry, index) => (
                <Cell key={entry.name} fill={CHART_COLORS[index % CHART_COLORS.length]} />
              ))}
            </Pie>
            <Tooltip />
          </PieChart>
        </ResponsiveContainer>
      )}
    </ChartCard>
  );
}

function LinkStats() {
  const { code = '' } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedDays = Number(searchParams.get('days'));
  const [days, setDays] = useState([7, 30, 90].includes(requestedDays) ? requestedDays : 7);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [paused, setPaused] = useState(false);
  const [updatedAt, setUpdatedAt] = useState(null);
  const busyRef = useRef(false);
  const elapsed = useElapsedSeconds(updatedAt);

  const refresh = useCallback(async (showLoading = false) => {
    if (busyRef.current) return;
    busyRef.current = true;
    if (showLoading) setLoading(true);
    try {
      const result = await api.linkStats(code, days);
      setData(result);
      setUpdatedAt(Date.now());
      setError('');
    } catch (requestError) {
      setError(requestError.status === 404 ? 'Enlace no encontrado' : requestError.message);
    } finally {
      setLoading(false);
      busyRef.current = false;
    }
  }, [code, days]);

  useEffect(() => {
    setSearchParams({ days: String(days) }, { replace: true });
    refresh(true);
  }, [days, refresh, setSearchParams]);

  useEffect(() => {
    if (paused) return undefined;
    const timer = window.setInterval(() => refresh(false), 5000);
    return () => window.clearInterval(timer);
  }, [paused, refresh]);

  function changeDays(event) {
    setDays(Number(event.target.value));
  }

  return (
    <>
      <header className="page-heading">
        <div>
          <Link className="back-link" to="/dashboard">← Volver a mis enlaces</Link>
          <div className="eyebrow">ESTADÍSTICAS DEL ENLACE</div>
          <h1><code>{code}</code></h1>
        </div>
        <div className="stats-controls">
          <label>
            Periodo
            <select value={days} onChange={changeDays}>
              <option value="7">7 días</option>
              <option value="30">30 días</option>
              <option value="90">90 días</option>
            </select>
          </label>
          <button className="button secondary" onClick={() => setPaused((value) => !value)}>
            {paused ? 'Reanudar' : 'Pausar'}
          </button>
        </div>
      </header>
      <div className="refresh-status" role="status">
        <span className={`live-dot ${paused ? 'paused' : ''}`} />
        {paused ? 'Actualización pausada' : updatedAt ? `Actualizado hace ${elapsed} s` : 'Actualizando…'}
      </div>
      {error && <ErrorMessage message={error} />}
      {loading && !data ? <Loading>Cargando estadísticas…</Loading> : data && (
        <>
          <section className="card total-card">
            <div>
              <div className="eyebrow">CLICS ACUMULADOS</div>
              <div className="total-value">{data.total.toLocaleString()}</div>
            </div>
            <span className="total-icon" aria-hidden="true">↗</span>
          </section>
          <StatsCharts data={data} />
        </>
      )}
      {!loading && !data && !error && <div className="empty-state card">No hay estadísticas disponibles.</div>}
    </>
  );
}

function Campaigns() {
  const [campaigns, setCampaigns] = useState([]);
  const [selected, setSelected] = useState('');
  const [days, setDays] = useState(7);
  const [report, setReport] = useState(null);
  const [loadingList, setLoadingList] = useState(true);
  const [loadingReport, setLoadingReport] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    api.campaigns()
      .then((result) => {
        if (!active) return;
        setCampaigns(result.campaigns);
      })
      .catch((requestError) => {
        if (active) setError(requestError.message);
      })
      .finally(() => {
        if (active) setLoadingList(false);
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!selected) {
      setReport(null);
      return undefined;
    }
    let active = true;
    setReport(null);
    setLoadingReport(true);
    setError('');
    api.campaignReport(selected, days)
      .then((result) => {
        if (active) setReport(result);
      })
      .catch((requestError) => {
        if (active) setError(requestError.status === 404 ? 'Campaña no encontrada.' : requestError.message);
      })
      .finally(() => {
        if (active) setLoadingReport(false);
      });
    return () => { active = false; };
  }, [selected, days]);

  return (
    <>
      <header className="page-heading">
        <div>
          <div className="eyebrow">INFORMES</div>
          <h1>Campañas</h1>
          <p className="muted">Consulta el rendimiento agregado de tus campañas.</p>
        </div>
        {selected && (
          <label>
            Periodo
            <select value={days} onChange={(event) => setDays(Number(event.target.value))}>
              <option value="7">7 días</option>
              <option value="30">30 días</option>
              <option value="90">90 días</option>
            </select>
          </label>
        )}
      </header>
      {error && <ErrorMessage message={error} />}
      {loadingList ? <Loading>Cargando campañas…</Loading> : campaigns.length === 0 ? (
        <div className="empty-state card">
          <div className="empty-icon">◷</div>
          <h3>No tienes campañas todavía</h3>
          <p className="muted">Añade una campaña al crear un enlace para ver sus informes.</p>
        </div>
      ) : (
        <section className="campaign-layout">
          <div className="card campaign-list">
            <h2>Tus campañas</h2>
            {campaigns.map((campaign) => (
              <button
                className={`campaign-item ${selected === campaign.campaign ? 'selected' : ''}`}
                key={campaign.campaign}
                onClick={() => setSelected(campaign.campaign)}
              >
                <span>
                  <strong>{campaign.campaign}</strong>
                  <small>{campaign.links} enlace(s)</small>
                </span>
                <span className="campaign-total">{campaign.total.toLocaleString()} clics</span>
              </button>
            ))}
          </div>
          <div className="campaign-detail">
            {!selected ? (
              <div className="empty-state card">Selecciona una campaña para ver el detalle.</div>
            ) : loadingReport ? <Loading>Cargando informe…</Loading> : report && (
              <>
                <section className="card total-card">
                  <div>
                    <div className="eyebrow">{report.campaign}</div>
                    <div className="total-value">{report.total.toLocaleString()} <span>clics</span></div>
                  </div>
                  <span className="total-icon" aria-hidden="true">◷</span>
                </section>
                <StatsCharts data={report} />
                <section className="card top-links">
                  <h2>Enlaces destacados</h2>
                  {report.topLinks.length === 0 ? <p className="muted">Sin clics registrados todavía.</p> : (
                    <ol>
                      {report.topLinks.map((link) => (
                        <li key={link.code}>
                          <Link to={`/links/${encodeURIComponent(link.code)}`}>{link.code}</Link>
                          <span>{link.clicks.toLocaleString()} clics</span>
                        </li>
                      ))}
                    </ol>
                  )}
                </section>
              </>
            )}
          </div>
        </section>
      )}
    </>
  );
}

export function App() {
  return (
    <HashRouter>
      <AppLayout>
        <Routes>
          <Route path="/login" element={<AuthPage mode="login" />} />
          <Route path="/register" element={<AuthPage mode="register" />} />
          <Route path="/dashboard" element={<ProtectedRoute><Dashboard /></ProtectedRoute>} />
          <Route path="/links/:code" element={<ProtectedRoute><LinkStats /></ProtectedRoute>} />
          <Route path="/campaigns" element={<ProtectedRoute><Campaigns /></ProtectedRoute>} />
          <Route path="*" element={<Navigate to={getToken() ? '/dashboard' : '/login'} replace />} />
        </Routes>
      </AppLayout>
    </HashRouter>
  );
}
