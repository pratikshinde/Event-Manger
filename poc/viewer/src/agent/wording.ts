// The planner's questions in Hindi and Kannada. The choices to tap stay in English, as decorators name them.

import type { Language } from './requirements';

export const LANGUAGES: [Language, string][] = [['en', 'English'], ['hi', 'हिन्दी'], ['kn', 'ಕನ್ನಡ']];

const TEXT: Record<string, { en?: string; hi: string; kn: string }> = {
  event: { hi: 'कौन सा कार्यक्रम है?', kn: 'ಯಾವ ಕಾರ್ಯಕ್ರಮ?' },
  venue: { hi: 'जगह कौन सी है?', kn: 'ಸ್ಥಳ ಯಾವುದು?' },
  area: { hi: 'आपकी जगह कितनी बड़ी है? ऐसे लिखें: 15 x 15 feet.', kn: 'ನಿಮ್ಮ ಜಾಗ ಎಷ್ಟು ದೊಡ್ಡದು? ಹೀಗೆ ಬರೆಯಿರಿ: 15 x 15 feet.' },
  guests: { hi: 'कितने मेहमान या कुर्सियाँ चाहिए?', kn: 'ಎಷ್ಟು ಅತಿಥಿಗಳು ಅಥವಾ ಕುರ್ಚಿಗಳು ಬೇಕು?' },
  seating: { hi: 'मेहमान कैसे बैठेंगे?', kn: 'ಅತಿಥಿಗಳು ಹೇಗೆ ಕುಳಿತುಕೊಳ್ಳಬೇಕು?' },
  stage: { hi: 'किस तरह का स्टेज चाहिए?', kn: 'ಯಾವ ರೀತಿಯ ವೇದಿಕೆ ಬೇಕು?' },
  side: { hi: 'स्टेज किस तरफ़ हो?', kn: 'ವೇದಿಕೆ ಯಾವ ಕಡೆ ಇರಬೇಕು?' },
  theme: { hi: 'कौन से रंग?', kn: 'ಯಾವ ಬಣ್ಣಗಳು?' },
  traditional: { hi: 'कौन सी पारंपरिक सजावट चाहिए?', kn: 'ಯಾವ ಸಾಂಪ್ರದಾಯಿಕ ಅಲಂಕಾರ ಬೇಕು?' },
  florals: { hi: 'फूलों की सजावट चाहिए?', kn: 'ಹೂವಿನ ಅಲಂಕಾರ ಬೇಕೆ?' },
  balloons: { hi: 'गुब्बारे चाहिए?', kn: 'ಬಲೂನ್‌ಗಳು ಬೇಕೆ?' },
  lights: { hi: 'कौन सी लाइट और पर्दे?', kn: 'ಯಾವ ದೀಪಗಳು ಮತ್ತು ಪರದೆಗಳು?' },
  atEntrance: { hi: 'प्रवेश द्वार पर क्या हो?', kn: 'ಪ್ರವೇಶದ್ವಾರದಲ್ಲಿ ಏನಿರಬೇಕು?' },
  message: { hi: 'स्वागत बोर्ड पर क्या लिखें?', kn: 'ಸ್ವಾಗತ ಫಲಕದಲ್ಲಿ ಏನು ಬರೆಯಬೇಕು?' },
  catering: { hi: 'हॉल में खाना और पानी रखें?', kn: 'ಸಭಾಂಗಣದಲ್ಲಿ ಊಟ ಮತ್ತು ನೀರು ಇರಬೇಕೆ?' },
  cateringSide: { hi: 'खाना और पानी किस तरफ़?', kn: 'ಊಟ ಮತ್ತು ನೀರು ಯಾವ ಕಡೆ?' },
  done: { en: 'That is everything I need. Tap an answer above to change it.', hi: 'मुझे सब जानकारी मिल गई। बदलने के लिए ऊपर किसी जवाब पर टैप करें।', kn: 'ನನಗೆ ಬೇಕಾದ ಎಲ್ಲಾ ಮಾಹಿತಿ ಸಿಕ್ಕಿತು. ಬದಲಿಸಲು ಮೇಲಿನ ಉತ್ತರವನ್ನು ಒತ್ತಿ.' },
};

/** without a video there is no camera direction to speak of */
const NO_VIDEO: Record<string, string> = { side: 'Which side should the stage be on? Ahead is the wall facing the door.' };

export function worded(id: string, english: string, language: Language, noVideo = false) {
  if (language !== 'en') return TEXT[id]?.[language] ?? english;
  return (noVideo && NO_VIDEO[id]) || english;
}
