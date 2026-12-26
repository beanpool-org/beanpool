/** The Market's category sheet on its own, in the language ?lang= names, for e2e/category-picker-320.mjs. Nothing here talks to a node. */
import { createRoot } from 'react-dom/client';
import type { UiLang } from '@beanpool/core';
import { showLanguage } from '../src/lib/language';
import { CategoryPickerModal } from '../src/components/CategoryPickerModal';
import '../src/index.css';

const lang = (new URLSearchParams(location.search).get('lang') ?? 'en') as UiLang;
void showLanguage(lang).then(() => {
    createRoot(document.getElementById('root')!).render(<CategoryPickerModal visible selected="food" onSelect={() => {}} onClose={() => {}} />);
});
