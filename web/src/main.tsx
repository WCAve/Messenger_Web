/** Entry point: mounts <App/> and the stylesheet. Built by esbuild (web/build.mjs). */
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import './styles.css';

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary
    fallback={
      <p className="pad" role="alert">
        Something went wrong while showing this page. <button onClick={() => location.reload()}>Reload</button>
      </p>
    }
  >
    <App />
  </ErrorBoundary>,
);
