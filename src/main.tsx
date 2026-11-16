import '@fontsource-variable/caveat';
import '@fontsource-variable/schibsted-grotesk';
import '@fontsource-variable/jetbrains-mono';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout';
import { I18nProvider } from './i18n';
import { AddMaterialPage } from './pages/AddMaterialPage';
import { AddPage } from './pages/AddPage';
import { CoursePage } from './pages/CoursePage';
import { DataPage } from './pages/DataPage';
import { FixPage } from './pages/FixPage';
import { GeneratePage } from './pages/GeneratePage';
import { HomePage } from './pages/HomePage';
import { NotFound } from './pages/NotFound';
import { StudyPage } from './pages/StudyPage';
import { initAnalytics } from './lib/analytics';
import './styles.css';

initAnalytics();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <I18nProvider>
      <HashRouter>
        <Routes>
          <Route element={<Layout />}>
            <Route index element={<HomePage />} />
            <Route path="c/:courseId" element={<CoursePage />} />
            <Route path="c/:courseId/study/:mode" element={<StudyPage />} />
            <Route path="c/:courseId/generate" element={<GeneratePage />} />
            <Route path="c/:courseId/fix/:bankId/:questionId" element={<FixPage />} />
            <Route path="add" element={<AddPage />} />
            <Route path="add-material" element={<AddMaterialPage />} />
            <Route path="data" element={<DataPage />} />
            <Route path="*" element={<NotFound />} />
          </Route>
        </Routes>
      </HashRouter>
    </I18nProvider>
  </StrictMode>,
);
