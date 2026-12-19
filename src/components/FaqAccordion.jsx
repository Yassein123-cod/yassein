import React, { useState } from 'react';
import { Plus } from 'lucide-react';
import { FAQ_TRANSLATIONS, pricingFaqAnswer } from '../i18n/translations';
import { useLanguage } from '../i18n/LanguageContext';
import { useMarket } from '../i18n/MarketContext';
import './FaqAccordion.css';

export default function FaqAccordion() {
  const { language } = useLanguage();
  const { market } = useMarket();
  const content = FAQ_TRANSLATIONS[language] || FAQ_TRANSLATIONS.ar;
  const [openIndex, setOpenIndex] = useState(null);

  return (
    <section className="faq-section" aria-labelledby="faq-title">
      <header className="faq-heading">
        <h2 id="faq-title">{content.title}</h2>
        <p>{content.description}</p>
      </header>
      <div className="faq-list">
        {content.questions.map((item, index) => {
          const entry = market === 'EG' && index === 3
            ? language === 'ar'
              ? { question: 'هل يدعم نمط الفواتير وضريبة القيمة المضافة في مصر؟', answer: 'يدعم نمط إنشاء الفواتير وضبط ضريبة القيمة المضافة، وتبلغ النسبة الافتراضية في مصر 14%. لا يتضمن النظام حالياً تكاملاً مع منظومة الفاتورة الإلكترونية المصرية؛ تحقّق من التزامات منشأتك لدى مصلحة الضرائب.' }
              : { question: 'Does Namat support invoices and VAT in Egypt?', answer: 'Namat supports invoices and configurable VAT, with a default rate of 14% for Egypt. It does not currently integrate with the Egyptian e-invoicing platform; check your obligations with the tax authority.' }
            : item;
          const { question } = entry;
          const answer = index === 5 ? pricingFaqAnswer(language, market) : entry.answer;
          const isOpen = openIndex === index;
          const answerId = `faq-answer-${index}`;

          return (
            <article className={`faq-card${isOpen ? ' is-open' : ''}`} key={question}>
              <button
                type="button"
                className="faq-question"
                aria-expanded={isOpen}
                aria-controls={answerId}
                onClick={() => setOpenIndex(isOpen ? null : index)}
              >
                <span>{question}</span>
                <span className="faq-icon" aria-hidden="true">
                  <Plus size={19} strokeWidth={2} />
                </span>
              </button>
              <div className={`faq-answer-grid${isOpen ? ' is-open' : ''}`} id={answerId} aria-hidden={!isOpen}>
                <div className="faq-answer-clip">
                  <p className="faq-answer">{answer}</p>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
