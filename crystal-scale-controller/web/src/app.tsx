import { useTranslation } from 'react-i18next';
import { Route, Routes } from 'react-router-dom';

function Home() {
  const { t } = useTranslation();

  return <h1 className="p-8 text-2xl font-semibold">{t('app.title')}</h1>;
}

export function App() {
  return (
    <Routes>
      <Route path="*" element={<Home />} />
    </Routes>
  );
}
