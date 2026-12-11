import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  CheckCircle2,
  FileSpreadsheet,
  FileText,
  Landmark,
  Pause,
  Play,
  QrCode,
  ReceiptText,
  ScanLine,
  ShoppingCart,
  Users,
  Volume2,
  VolumeX
} from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';
import './InteractiveGuide.css';

const YOUTUBE_VIDEO_URL = '';
const DURATION = 24;

function getYouTubeEmbedUrl(value) {
  const trimmed = value.trim();
  if (!trimmed) return '';

  try {
    const url = new URL(trimmed);
    let videoId = '';
    if (url.hostname.includes('youtu.be')) {
      videoId = url.pathname.slice(1);
    } else if (url.hostname.includes('youtube.com')) {
      videoId = url.searchParams.get('v') || url.pathname.match(/\/embed\/([^/?]+)/)?.[1] || '';
    }
    return videoId ? `https://www.youtube.com/embed/${videoId}` : '';
  } catch {
    return '';
  }
}

function formatTime(seconds) {
  const safeSeconds = Math.max(0, Math.min(DURATION, Math.floor(seconds)));
  const minutes = Math.floor(safeSeconds / 60);
  const remainingSeconds = safeSeconds % 60;
  return `${minutes}:${String(remainingSeconds).padStart(2, '0')}`;
}

export default function InteractiveGuide() {
  const { language, t } = useLanguage();
  const [isPlaying, setIsPlaying] = usePlayingState();
  const [elapsed, setElapsed] = useState(0);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const audioContextRef = useRef(null);

  const scenes = useMemo(() => [
    {
      start: 0,
      end: 6,
      title: t('نقطة البيع السريعة', 'Fast Point of Sale'),
      label: t('POS وفاتورة ضريبية', 'POS & tax invoice'),
      speech: language === 'ar'
        ? 'ابدأ البيع السريع وأصدر فاتورة ضريبية برمز ضريبي.'
        : 'Start fast point of sale and issue a ZATCA tax invoice.',
      Icon: ShoppingCart
    },
    {
      start: 6,
      end: 12,
      title: t('مسح فواتير المشتريات', 'Scan purchase invoices'),
      label: t('OCR واستخراج البيانات', 'OCR data extraction'),
      speech: language === 'ar'
        ? 'امسح فاتورة المشتريات ليستخرج نمط بيانات المورد والأصناف والضريبة.'
        : 'Scan a purchase invoice so Namat extracts supplier, items, and VAT.',
      Icon: ScanLine
    },
    {
      start: 12,
      end: 18,
      title: t('مساعد نمط الذكي', 'Namat AI Assistant'),
      label: t('أوامر اللهجة العامية', 'Arabic dialect commands'),
      speech: language === 'ar'
        ? 'اطلب من مساعد نمط الذكي تسجيل مصروف أو إضافة عميل باللهجة العامية.'
        : 'Ask Namat AI Assistant to record an expense or add a customer.',
      Icon: Bot
    },
    {
      start: 18,
      end: 24,
      title: t('الإقرار الضريبي وميزان المراجعة', 'VAT filing & trial balance'),
      label: t('إقرار ربع سنوي لكل فرع', 'Quarterly filing per branch'),
      speech: language === 'ar'
        ? 'راجع إقرار ضريبة القيمة المضافة وميزان المراجعة لكل فرع.'
        : 'Review the VAT return and trial balance for each branch.',
      Icon: Landmark
    }
  ], [language, t]);

  const activeScene = Math.min(3, Math.floor(elapsed / 6));
  const embedUrl = getYouTubeEmbedUrl(YOUTUBE_VIDEO_URL);

  const playTransitionTone = () => {
    if (!soundEnabled) return;
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;

    const context = audioContextRef.current || new AudioContext();
    audioContextRef.current = context;
    if (context.state === 'suspended') context.resume();

    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = 'sine';
    oscillator.frequency.setValueAtTime(540, context.currentTime);
    oscillator.frequency.exponentialRampToValueAtTime(720, context.currentTime + 0.12);
    gain.gain.setValueAtTime(0.0001, context.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.045, context.currentTime + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + 0.16);
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start();
    oscillator.stop(context.currentTime + 0.17);
  };

  useEffect(() => {
    if (!isPlaying) return undefined;

    const timer = window.setInterval(() => {
      setElapsed((current) => {
        if (current >= DURATION) {
          setIsPlaying(false);
          return DURATION;
        }
        return Math.min(DURATION, current + 0.25);
      });
    }, 250);

    return () => window.clearInterval(timer);
  }, [isPlaying, setIsPlaying]);

  useEffect(() => {
    if (!isPlaying || !soundEnabled) return undefined;

    playTransitionTone();
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(scenes[activeScene].speech);
      utterance.lang = language === 'ar' ? 'ar-SA' : 'en-US';
      utterance.rate = 1.12;
      utterance.pitch = 1;
      window.speechSynthesis.speak(utterance);
    }

    return () => {
      if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    };
  }, [activeScene, isPlaying, language, soundEnabled]);

  useEffect(() => () => {
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
  }, []);

  const togglePlayback = () => {
    if (elapsed >= DURATION) setElapsed(0);
    setIsPlaying((playing) => !playing);
  };

  const seekTo = (nextTime) => {
    setElapsed(nextTime);
  };

  const toggleSound = () => {
    setSoundEnabled((enabled) => {
      if (enabled && 'speechSynthesis' in window) window.speechSynthesis.cancel();
      return !enabled;
    });
  };

  return (
    <div className="interactive-guide" dir={language === 'ar' ? 'rtl' : 'ltr'}>
      <div className="interactive-guide-heading">
        <div>
          <span className="landing-section-kicker">{t('جولة تفاعلية', 'Interactive walkthrough')}</span>
          <h2>{t('شاهد كيف يعمل نظام نمط في ثوانٍ', 'See how Namat works in seconds')}</h2>
        </div>
      </div>

      <div className="interactive-guide-player">
        <div className="interactive-guide-screen">
          {embedUrl ? (
            <iframe
              className="interactive-guide-youtube"
              src={embedUrl}
              title={t('فيديو نظام نمط', 'Namat product video')}
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
            />
          ) : (
            <>
              <div className="interactive-guide-screen-top">
                <span className="interactive-guide-status"><i /> Namat ERP</span>
                <span className="interactive-guide-counter">{formatTime(elapsed)} / 0:24</span>
              </div>
              <div className={`interactive-guide-scene scene-${activeScene + 1}`} key={activeScene}>
                {activeScene === 0 && <POSScene />}
                {activeScene === 1 && <OCRScene />}
                {activeScene === 2 && <AIScene />}
                {activeScene === 3 && <TaxScene />}
              </div>
            </>
          )}
        </div>

        <div className="interactive-guide-controls">
          <button
            type="button"
            className="interactive-guide-play"
            onClick={togglePlayback}
            aria-label={isPlaying ? t('إيقاف مؤقت', 'Pause') : t('تشغيل', 'Play')}
          >
            {isPlaying ? <Pause size={21} fill="currentColor" /> : <Play size={21} fill="currentColor" />}
          </button>
          <button
            type="button"
            className="interactive-guide-mute"
            onClick={toggleSound}
            aria-label={soundEnabled ? t('كتم الصوت', 'Mute') : t('تشغيل الصوت', 'Unmute')}
            title={soundEnabled ? t('كتم الصوت', 'Mute') : t('تشغيل الصوت', 'Unmute')}
          >
            {soundEnabled ? <Volume2 size={18} /> : <VolumeX size={18} />}
          </button>
          <span className="interactive-guide-time">{formatTime(elapsed)}</span>
          <div className="interactive-guide-progress">
            <input
              type="range"
              min="0"
              max={DURATION}
              step="0.25"
              value={elapsed}
              onChange={(event) => seekTo(Number(event.target.value))}
              aria-label={t('شريط تقدم المشاهد', 'Product tour timeline')}
            />
            <span style={{ width: `${(elapsed / DURATION) * 100}%` }} />
          </div>
          <span className="interactive-guide-duration">0:24</span>
        </div>

        <div className="interactive-guide-steps" aria-label={t('مشاهد الجولة', 'Tour scenes')}>
          {scenes.map((scene, index) => {
            const SceneIcon = scene.Icon;
            return (
              <button
                type="button"
                key={scene.title}
                className={index === activeScene ? 'is-active' : ''}
                onClick={() => seekTo(scene.start)}
              >
                <span className="interactive-guide-step-icon"><SceneIcon size={18} /></span>
                <span className="interactive-guide-step-copy">
                  <small>{String(index + 1).padStart(2, '0')} · {formatTime(scene.start)}-{formatTime(scene.end)}</small>
                  <strong>{scene.title}</strong>
                  <em>{scene.label}</em>
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function usePlayingState() {
  return useState(false);
}

function POSScene() {
  return (
    <div className="guide-demo-grid">
      <div className="guide-pos-panel">
        <div className="guide-panel-header"><ShoppingCart size={16} /><strong>نقطة البيع</strong><span>فاتورة #1048</span></div>
        <span className="guide-pos-click" aria-hidden="true" />
        <div className="guide-pos-items">
          <div><span>قهوة عربية</span><strong>18.40 ر.س</strong></div>
        </div>
        <div className="guide-pos-items">
          <div><span>كيكة فاخرة</span><strong>34.50 ر.س</strong></div>
        </div>
        <div className="guide-pos-total"><span>الإجمالي شامل الضريبة</span><strong>52.90 ر.س</strong></div>
      </div>
      <div className="guide-invoice-panel">
        <div className="guide-invoice-brand"><ReceiptText size={18} /><strong>فاتورة ضريبية مبسطة</strong></div>
        <span>الرقم الضريبي: 310000000000003</span>
        <div className="guide-qr" aria-label="ZATCA QR">
          {Array.from({ length: 49 }, (_, index) => <i key={index} className={(index % 7 === 0 || index < 7 || index > 41) ? 'on' : ''} />)}
          <QrCode className="guide-qr-icon" size={24} />
        </div>
        <small>ZATCA QR</small>
      </div>
    </div>
  );
}

function OCRScene() {
  return (
    <div className="guide-demo-grid guide-demo-grid-ocr">
      <div className="guide-document">
        <div className="guide-document-head"><FileText size={17} /><strong>فاتورة مشتريات</strong></div>
        <div className="guide-document-lines"><i /><i /><i /><i /></div>
        <span className="guide-scan-beam" />
      </div>
      <div className="guide-extraction">
        <div className="guide-extraction-title"><ScanLine size={18} /><strong>تم استخراج البيانات</strong><CheckCircle2 size={16} /></div>
        <div><span>المورد</span><strong>شركة الإمداد الوطنية</strong></div>
        <div><span>الأصناف</span><strong>6 أصناف</strong></div>
        <div><span>الضريبة 15%</span><strong>487.50 ر.س</strong></div>
      </div>
    </div>
  );
}

function AIScene() {
  return (
    <div className="guide-demo-grid guide-demo-grid-ai">
      <div className="guide-ai-orb"><Bot size={36} /><span /></div>
      <div className="guide-chat">
        <div className="guide-chat-user"><span className="guide-typed-command">سجل مصروف قهوة 150 ريال</span></div>
        <div className="guide-chat-ai guide-chat-answer-one"><Bot size={15} /><span>تم تسجيل المصروف وترحيله للحساب المناسب.</span></div>
        <div className="guide-chat-user guide-chat-command-two">أضف عميل اسمه أحمد التجريبي</div>
        <div className="guide-chat-ai guide-chat-answer-two"><Bot size={15} /><span>تمت إضافة العميل بنجاح.</span></div>
      </div>
      <div className="guide-ai-actions"><span><Users size={14} /> عميل جديد</span><span><ReceiptText size={14} /> مصروف مسجل</span></div>
    </div>
  );
}

function TaxScene() {
  const [amount, setAmount] = useState(0);

  useEffect(() => {
    const start = 0;
    const end = 38450;
    const startTime = performance.now();
    const timer = window.setInterval(() => {
      const progress = Math.min(1, (performance.now() - startTime) / 900);
      setAmount(Math.round(start + (end - start) * progress));
      if (progress >= 1) window.clearInterval(timer);
    }, 30);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <div className="guide-demo-grid guide-demo-grid-tax">
      <div className="guide-tax-card">
        <div className="guide-panel-header"><Landmark size={16} /><strong>إقرار ضريبة القيمة المضافة</strong></div>
        <span>الربع الرابع 2026</span>
        <div className="guide-tax-amount"><small>الضريبة المستحقة</small><strong>{amount.toLocaleString('en-US')} ر.س</strong></div>
        <button type="button">جاهز للإقرار</button>
      </div>
      <div className="guide-trial-card">
        <div className="guide-panel-header"><FileSpreadsheet size={16} /><strong>ميزان المراجعة</strong></div>
        <span>فرع الرياض · نوفمبر</span>
        <div className="guide-trial-row"><span>النقدية</span><strong>248,100</strong></div>
        <div className="guide-trial-row"><span>المبيعات</span><strong>512,800</strong></div>
        <div className="guide-trial-row"><span>الضريبة</span><strong>38,450</strong></div>
      </div>
    </div>
  );
}
