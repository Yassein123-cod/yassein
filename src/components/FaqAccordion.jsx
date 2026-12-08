import React, { useState } from 'react';
import { Plus } from 'lucide-react';
import { FAQ_TRANSLATIONS } from '../i18n/translations';
import { useLanguage } from '../i18n/LanguageContext';
import './FaqAccordion.css';

export default function FaqAccordion() {
  const { language } = useLanguage();
  const content = FAQ_TRANSLATIONS[language] || FAQ_TRANSLATIONS.ar;
  const [openIndex, setOpenIndex] = useState(null);

  return (
    <section className="faq-section" aria-labelledby="faq-title">
      <header className="faq-heading">
        <h2 id="faq-title">{content.title}</h2>
        <p>{content.description}</p>
      </header>
      <div className="faq-list">
        {content.questions.map(({ question, answer }, index) => {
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
