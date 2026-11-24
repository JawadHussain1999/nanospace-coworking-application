import { useEffect, useState } from 'react';
import { DATA_CHANGED_EVENT } from '../services/api';

export default function useDataChangeVersion() {
  const [version, setVersion] = useState(0);

  useEffect(() => {
    const handleDataChanged = () => setVersion((current) => current + 1);
    window.addEventListener(DATA_CHANGED_EVENT, handleDataChanged);
    return () => window.removeEventListener(DATA_CHANGED_EVENT, handleDataChanged);
  }, []);

  return version;
}
