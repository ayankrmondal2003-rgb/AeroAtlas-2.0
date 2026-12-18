// Story mode script: a narrated tour for school students (Explorer level, roughly classes 5 to 8).
//
// Plain data, no DOM, so it can be tested in Node and translated: a language is a key in STORY
// with the same chapters and beats (actions, tasks and which quiz answer is right stay the same;
// a test checks this), plus its UI strings and locked-screen text.
// Languages: English, Hindi and Bengali.
// Facts are kept to well-established figures, and the Indian missions (Chandrayaan-1 and -3,
// Mangalyaan) are named for Indian classrooms. The guide is a fictional character voiced by the
// browser's text-to-speech (an adult voice: no child voice is imitated).
//
// Beat fields:
//   say    what Nova says (also shown as the caption)
//   act    a scene action the player knows (ACTIONS below); arg is its argument
//   task   { kind: 'focus', id, hint, done }: waits for the student to click a body
//   quiz   { q, options: [{ text, correct }], right, wrong }

export const LANGUAGES = [
  { id: 'en', name: 'English', voiceLang: 'en-IN', ready: true },
  { id: 'hi', name: 'हिन्दी', voiceLang: 'hi-IN', ready: true },
  { id: 'bn', name: 'বাংলা', voiceLang: 'bn-IN', ready: true },
];

/** Scene actions the player implements: a script may only use these. */
/**
 * Speech-only spelling fixes: the caption keeps the correct spelling, the voice gets a spelling it
 * says right. Some Hindi voices misread the ai-matra with anusvara (ैं) in हैं / मैं as an "o"
 * sound; written with an n it is read as the intended "hain" / "main". Same length, so the
 * caption's word highlighting stays in step.
 */
export const SPEECH_FIX = {
  hi: [[/ैं/g, 'ैन']],
};
export const speechText = (lang, text) => (SPEECH_FIX[lang] || []).reduce((t, [re, to]) => t.replace(re, to), text);

export const ACTIONS = ['overview', 'focus', 'moon', 'southPole', 'land', 'moonWalk', 'mars', 'marsLook'];

// ------------------------------------------------------------------ English
const en = [
  {
    id: 'solar', title: 'Our Solar System', start: 'solar', free: true,
    beats: [
      { act: 'overview', say: "Hi! I'm Nova, your space guide. Today we're going on a journey across our Solar System: from the Sun, past every planet, to the Moon and Mars. Ready? Let's go!" },
      { act: 'focus', arg: 'sun', say: 'This is the Sun, our star. It is so big that about one point three million Earths could fit inside it. Its gravity holds every planet on its path around it. That path is called an orbit.' },
      { act: 'focus', arg: 'mercury', say: 'Mercury is the closest planet to the Sun, and the smallest. It races around the Sun in just 88 days. It has almost no air to hold heat, so its days reach about 430 degrees Celsius, and its nights drop to minus 180!' },
      { act: 'focus', arg: 'venus', say: 'Venus is the second planet, but it is the hottest of all, at about 465 degrees Celsius. Thick clouds of carbon dioxide trap the heat like a blanket. Venus also spins backwards, so there the Sun rises in the west!' },
      { act: 'focus', arg: 'earth', say: "And here's home: Earth, the third planet. It is the only planet we know with oceans of liquid water, and with life. See the small grey ball next to it? That's our Moon, drawn at its real size compared with Earth: about a quarter as wide." },
      { act: 'focus', arg: 'mars', say: "The fourth planet is Mars, the red planet. Hold on to your curiosity: we'll land there at the end of our journey!" },
      { act: 'overview', say: 'Mercury, Venus, Earth and Mars are rocky worlds. Past Mars there is a belt of rocky asteroids. Then come the four giants: Jupiter, Saturn, Uranus and Neptune, made mostly of gas and ice.' },
      { act: 'focus', arg: 'jupiter', say: 'Jupiter is the biggest planet of all: more than one thousand three hundred Earths could fit inside it. Its Great Red Spot is a giant storm, wider than Earth, that has been raging for hundreds of years!' },
      { act: 'overview', say: 'Your turn! Find Saturn, the planet with the beautiful rings, and click on it.',
        task: { kind: 'focus', id: 'saturn', hint: 'Click Saturn, the planet with the rings', done: "Great job! Saturn's rings are made of billions of pieces of ice and rock. And here's a surprise: Saturn is so light for its size that it would float in a giant bathtub of water!" } },
      { act: 'focus', arg: 'uranus', say: 'Uranus is an ice giant that spins on its side, like a rolling ball. Because of that, each of its poles gets about 42 years of sunlight, and then 42 years of darkness!' },
      { act: 'focus', arg: 'neptune', say: 'Neptune is the farthest planet, about 30 times farther from the Sun than Earth. It has the fastest winds in the Solar System, over 2,000 kilometres per hour. One year on Neptune lasts 165 Earth years!' },
      { act: 'overview', say: "Here's a secret: on this map the planets are drawn much closer together than they really are. If we drew the distances to scale, the planets would be too tiny to see!" },
    ],
  },
  {
    id: 'moon', title: 'The Moon', start: 'solar',
    beats: [
      { act: 'focus', arg: 'moon', say: "Let's visit our nearest neighbour, the Moon. It is about three hundred and eighty-four thousand kilometres away. The Apollo astronauts took about three days to get there." },
      { act: 'moon', say: "This globe is made from real photos taken by NASA's Lunar Reconnaissance Orbiter, a spacecraft that has been circling the Moon since 2009." },
      { say: 'The Moon always shows the same face to Earth, because it spins exactly once each time it goes around us.' },
      { act: 'southPole', say: "Now we're flying to the Moon's south pole. Some craters here are so deep that sunlight never reaches their floors. Scientists think ice is hiding in those dark, freezing places." },
      { say: "India is part of this story! In 2009, India's Chandrayaan-1 helped find signs of water on the Moon. And in 2023, Chandrayaan-3 became the first mission to land near the Moon's south pole." },
      { say: "Why does ice matter? Ice can give astronauts water to drink and oxygen to breathe, and it can even be turned into rocket fuel. That's why NASA's Artemis missions plan to explore this region." },
      { act: 'land', arg: 'lola-site06-nobile-rim-1', say: "Let's land on the rim of Nobile crater. This 3D ground is built from laser measurements taken every five metres." },
      { say: "The Moon has no air, so there is no wind and no sound. Its gravity is only about one sixth of Earth's. If you weigh thirty-six kilos at home, you'd feel like just six kilos on the Moon!" },
      { act: 'moonWalk', say: "This line is a planned moonwalk. The app checks that the ground isn't too steep, and that the astronaut's oxygen will last the whole trip, with some left over to be safe." },
      { say: 'Quick quiz!',
        quiz: { q: "Why do scientists want to explore the Moon's south pole?",
          options: [{ text: 'There may be ice in its dark craters', correct: true }, { text: 'It is the warmest place on the Moon' }, { text: 'It has the most air to breathe' }],
          right: 'Correct! Ice in those shadowy craters could give future explorers water, air and fuel.',
          wrong: 'Not quite. The answer is ice! The dark craters at the south pole may hold ice, which could give explorers water, air and fuel.' } },
    ],
  },
  {
    id: 'mars', title: 'Mars, the Red Planet', start: 'any',
    beats: [
      { act: 'mars', say: 'Next stop: Mars, the red planet. Mars looks red because its dust contains iron oxide. That is rust!' },
      { act: 'marsLook', say: 'This is Jezero crater. Billions of years ago, a river flowed into a lake right here, and left behind this fan-shaped delta.' },
      { say: "In February 2021, NASA's Perseverance rover landed in this crater. It is looking for signs of ancient life, and collecting rock samples that could one day be brought back to Earth." },
      { say: "India reached Mars too! In 2014, India's Mangalyaan became the first mission to reach Mars orbit on a country's very first try." },
      { say: 'Mars has Olympus Mons, the tallest volcano in the Solar System: about two and a half times as tall as Mount Everest. Mars also has two tiny moons, called Phobos and Deimos.' },
      { say: 'A day on Mars is called a sol. It is about forty minutes longer than a day on Earth, and a year on Mars lasts almost two Earth years.' },
      { say: 'One more quiz!',
        quiz: { q: 'Why does Mars look red?',
          options: [{ text: 'It is very hot, like fire' }, { text: 'Its dust contains rust (iron oxide)', correct: true }, { text: 'It is covered in red plants' }],
          right: 'Yes! Mars is covered in rusty dust, which gives the whole planet its red colour.',
          wrong: 'Good try! Mars is actually cold. It looks red because its dust contains rust, called iron oxide.' } },
      { say: "What a journey! Let's fly back out to the whole Solar System for one last challenge." },
    ],
  },
  {
    id: 'quiz', title: 'Final Quiz', start: 'solar',
    beats: [
      { act: 'overview', say: 'We\'re back where we started! Now it\'s time for the final quiz: five questions about everything we\'ve seen. Ready?' },
      { say: 'Question one!',
        quiz: { q: 'Which planet is the hottest?',
          options: [{ text: 'Mercury' }, { text: 'Venus', correct: true }, { text: 'Mars' }],
          right: 'Correct! Venus is the hottest planet, about 465 degrees, because its thick clouds trap heat like a blanket.',
          wrong: 'Not quite! It\'s Venus. Mercury is closer to the Sun, but Venus\'s thick clouds trap the heat, so it stays at about 465 degrees.' } },
      { say: 'Question two!',
        quiz: { q: 'Which is the biggest planet?',
          options: [{ text: 'Saturn' }, { text: 'Jupiter', correct: true }, { text: 'Neptune' }],
          right: 'Yes! Jupiter is so big that more than one thousand three hundred Earths could fit inside it.',
          wrong: 'Good try! The biggest planet is Jupiter. More than one thousand three hundred Earths could fit inside it.' } },
      { say: 'Question three!',
        quiz: { q: 'Which mission was the first to land near the Moon\'s south pole?',
          options: [{ text: 'Mangalyaan' }, { text: 'Chandrayaan-1' }, { text: 'Chandrayaan-3', correct: true }],
          right: 'Well done! In 2023, India\'s Chandrayaan-3 became the first mission to land near the Moon\'s south pole.',
          wrong: 'Not quite! The answer is Chandrayaan-3, which landed near the Moon\'s south pole in 2023.' } },
      { say: 'Question four!',
        quiz: { q: 'What is a day on Mars called?',
          options: [{ text: 'A sol', correct: true }, { text: 'A moonday' }, { text: 'A rover' }],
          right: 'Right! A sol is about forty minutes longer than a day on Earth.',
          wrong: 'Not quite! A day on Mars is called a sol. It is about forty minutes longer than a day on Earth.' } },
      { say: 'Last question!',
        quiz: { q: 'How strong is the Moon\'s gravity compared with Earth\'s?',
          options: [{ text: 'About one sixth', correct: true }, { text: 'About half' }, { text: 'Twice as strong' }],
          right: 'Excellent! The Moon\'s gravity is only about one sixth of Earth\'s, so you would feel much lighter there.',
          wrong: 'Not quite! The Moon\'s gravity is only about one sixth of Earth\'s. Someone who weighs thirty-six kilos here would feel like six kilos there.' } },
      { say: 'Mission complete, explorer! You\'ve travelled from the Sun to the Moon and Mars. Keep exploring. Maybe one day, you\'ll walk on Mars yourself!' },
    ],
  },
];

// ------------------------------------------------------------------ Hindi
const hi = [
  {
    id: 'solar', title: 'हमारा सौरमंडल', start: 'solar', free: true,
    beats: [
      { act: 'overview', say: 'नमस्ते! मैं नोवा हूँ, तुम्हारी अंतरिक्ष गाइड। आज हम सौरमंडल की सैर पर चलेंगे: सूरज से, हर ग्रह के पास से होते हुए, चाँद और मंगल तक। तैयार हो? चलो चलें!' },
      { act: 'focus', arg: 'sun', say: 'यह है सूरज, हमारा तारा। यह इतना बड़ा है कि इसके अंदर लगभग 13 लाख पृथ्वियाँ समा सकती हैं। इसका गुरुत्वाकर्षण हर ग्रह को अपने चारों ओर एक रास्ते पर घुमाता है। इस रास्ते को कक्षा कहते हैं।' },
      { act: 'focus', arg: 'mercury', say: 'बुध सूरज के सबसे पास का ग्रह है, और सबसे छोटा भी। यह सिर्फ 88 दिनों में सूरज का एक चक्कर लगा लेता है। यहाँ गर्मी रोकने के लिए लगभग कोई हवा नहीं है, इसलिए दिन में तापमान लगभग 430 डिग्री सेल्सियस तक पहुँचता है, और रात में माइनस 180 डिग्री तक गिर जाता है!' },
      { act: 'focus', arg: 'venus', say: 'शुक्र दूसरा ग्रह है, लेकिन सबसे गरम ग्रह यही है, लगभग 465 डिग्री सेल्सियस! कार्बन डाइऑक्साइड के घने बादल गर्मी को कंबल की तरह रोक लेते हैं। शुक्र उल्टी दिशा में घूमता है, इसलिए वहाँ सूरज पश्चिम से उगता है!' },
      { act: 'focus', arg: 'earth', say: 'और यह है हमारा घर: पृथ्वी, तीसरा ग्रह। यह अकेला ग्रह है जिसके बारे में हम जानते हैं कि यहाँ पानी के महासागर हैं, और जीवन है। इसके पास वह छोटी धूसर गेंद देखी? वह हमारा चाँद है, पृथ्वी की तुलना में अपने असली आकार में: लगभग एक चौथाई चौड़ा।' },
      { act: 'focus', arg: 'mars', say: 'चौथा ग्रह है मंगल, लाल ग्रह। अपनी जिज्ञासा संभाल कर रखो: यात्रा के अंत में हम वहाँ उतरेंगे!' },
      { act: 'overview', say: 'बुध, शुक्र, पृथ्वी और मंगल चट्टानी ग्रह हैं। मंगल के बाद क्षुद्रग्रहों की एक पट्टी है। फिर आते हैं चार विशाल ग्रह: बृहस्पति, शनि, यूरेनस और नेप्च्यून, जो ज़्यादातर गैस और बर्फ से बने हैं।' },
      { act: 'focus', arg: 'jupiter', say: 'बृहस्पति सबसे बड़ा ग्रह है: इसके अंदर 1300 से भी ज़्यादा पृथ्वियाँ समा सकती हैं। इसका बड़ा लाल धब्बा एक विशाल तूफ़ान है, जो पृथ्वी से भी चौड़ा है और सैकड़ों सालों से चल रहा है!' },
      { act: 'overview', say: 'अब तुम्हारी बारी! शनि को ढूँढो, सुंदर छल्लों वाला ग्रह, और उस पर क्लिक करो।',
        task: { kind: 'focus', id: 'saturn', hint: 'शनि पर क्लिक करो, छल्लों वाला ग्रह', done: 'शाबाश! शनि के छल्ले बर्फ और चट्टान के अरबों टुकड़ों से बने हैं। और एक मज़ेदार बात: शनि अपने आकार के हिसाब से इतना हल्का है कि पानी के एक विशाल टब में तैर सकता है!' } },
      { act: 'focus', arg: 'uranus', say: 'यूरेनस, जिसे अरुण भी कहते हैं, एक बर्फीला विशाल ग्रह है जो अपनी करवट पर घूमता है, जैसे कोई लुढ़कती गेंद। इसी वजह से इसके हर ध्रुव पर लगभग 42 साल तक धूप रहती है, और फिर 42 साल तक अँधेरा!' },
      { act: 'focus', arg: 'neptune', say: 'नेप्च्यून, यानी वरुण, सबसे दूर का ग्रह है: सूरज से पृथ्वी की तुलना में लगभग 30 गुना दूर। यहाँ सौरमंडल की सबसे तेज़ हवाएँ चलती हैं, 2000 किलोमीटर प्रति घंटे से भी तेज़। नेप्च्यून का एक साल हमारे 165 सालों के बराबर है!' },
      { act: 'overview', say: 'एक राज़ की बात: इस नक्शे पर ग्रहों को असल से बहुत पास-पास दिखाया गया है। अगर हम दूरियाँ असली पैमाने पर बनाते, तो ग्रह इतने छोटे होते कि दिखाई ही नहीं देते!' },
    ],
  },
  {
    id: 'moon', title: 'चाँद', start: 'solar',
    beats: [
      { act: 'focus', arg: 'moon', say: 'चलो अपने सबसे करीबी पड़ोसी, चाँद पर चलते हैं। यह लगभग 3 लाख 84 हज़ार किलोमीटर दूर है। अपोलो के अंतरिक्ष यात्रियों को वहाँ पहुँचने में लगभग तीन दिन लगे थे।' },
      { act: 'moon', say: 'यह गोला नासा के लूनर रिकॉनिसेंस ऑर्बिटर की असली तस्वीरों से बना है। यह अंतरिक्ष यान 2009 से चाँद के चक्कर लगा रहा है।' },
      { say: 'चाँद हमेशा पृथ्वी को अपना एक ही चेहरा दिखाता है, क्योंकि हमारा एक चक्कर लगाने में यह अपनी धुरी पर भी ठीक एक बार घूमता है।' },
      { act: 'southPole', say: 'अब हम चाँद के दक्षिणी ध्रुव की ओर उड़ रहे हैं। यहाँ के कुछ गड्ढे इतने गहरे हैं कि उनके तल तक कभी धूप नहीं पहुँचती। वैज्ञानिकों का मानना है कि उन अँधेरी, ठंडी जगहों में बर्फ छिपी है।' },
      { say: 'इस कहानी में भारत भी है! 2009 में भारत के चंद्रयान-1 ने चाँद पर पानी के निशान ढूँढने में मदद की। और 2023 में चंद्रयान-3 चाँद के दक्षिणी ध्रुव के पास उतरने वाला पहला मिशन बना।' },
      { say: 'बर्फ इतनी ज़रूरी क्यों है? बर्फ से अंतरिक्ष यात्रियों को पीने का पानी और साँस लेने के लिए ऑक्सीजन मिल सकती है, और इससे रॉकेट का ईंधन भी बन सकता है। इसीलिए नासा के आर्टेमिस मिशन इस इलाके की खोज करना चाहते हैं।' },
      { act: 'land', arg: 'lola-site06-nobile-rim-1', say: 'चलो नोबिले गड्ढे के किनारे पर उतरते हैं। यह 3D ज़मीन हर पाँच मीटर पर ली गई लेज़र मापों से बनी है।' },
      { say: 'चाँद पर हवा नहीं है, इसलिए वहाँ न हवा चलती है, न कोई आवाज़ सुनाई देती है। वहाँ का गुरुत्वाकर्षण पृथ्वी का सिर्फ छठा हिस्सा है। अगर तुम्हारा वज़न यहाँ 36 किलो है, तो चाँद पर तुम्हें सिर्फ 6 किलो जैसा महसूस होगा!' },
      { act: 'moonWalk', say: 'यह लाइन चाँद पर चलने की एक योजना है। ऐप जाँचता है कि ज़मीन ज़्यादा ढलान वाली तो नहीं, और अंतरिक्ष यात्री की ऑक्सीजन पूरी यात्रा तक चलेगी, और सुरक्षा के लिए कुछ बच भी जाएगी।' },
      { say: 'छोटा सा क्विज़!',
        quiz: { q: 'वैज्ञानिक चाँद के दक्षिणी ध्रुव की खोज क्यों करना चाहते हैं?',
          options: [{ text: 'इसके अँधेरे गड्ढों में बर्फ हो सकती है', correct: true }, { text: 'यह चाँद की सबसे गरम जगह है' }, { text: 'यहाँ साँस लेने के लिए सबसे ज़्यादा हवा है' }],
          right: 'सही जवाब! उन अँधेरे गड्ढों की बर्फ भविष्य के खोजकर्ताओं को पानी, हवा और ईंधन दे सकती है।',
          wrong: 'ऐसा नहीं है। सही जवाब है बर्फ! दक्षिणी ध्रुव के अँधेरे गड्ढों में बर्फ हो सकती है, जिससे खोजकर्ताओं को पानी, हवा और ईंधन मिल सकता है।' } },
    ],
  },
  {
    id: 'mars', title: 'मंगल, लाल ग्रह', start: 'any',
    beats: [
      { act: 'mars', say: 'अगला पड़ाव: मंगल, लाल ग्रह। मंगल लाल इसलिए दिखता है क्योंकि इसकी धूल में आयरन ऑक्साइड है। यानी जंग!' },
      { act: 'marsLook', say: 'यह है जेज़ेरो क्रेटर। अरबों साल पहले यहाँ एक नदी एक झील में आकर मिलती थी, और उसने यह पंखे जैसा डेल्टा बना दिया।' },
      { say: 'फरवरी 2021 में नासा का पर्सिवियरेंस रोवर इसी क्रेटर में उतरा। यह प्राचीन जीवन के निशान ढूँढ रहा है, और चट्टानों के ऐसे नमूने इकट्ठा कर रहा है जिन्हें एक दिन पृथ्वी पर लाया जा सकता है।' },
      { say: 'भारत भी मंगल तक पहुँचा है! 2014 में भारत का मंगलयान, किसी देश की पहली ही कोशिश में मंगल की कक्षा में पहुँचने वाला पहला मिशन बना।' },
      { say: 'मंगल पर सौरमंडल का सबसे ऊँचा ज्वालामुखी है, ओलंपस मॉन्स, जो माउंट एवरेस्ट से लगभग ढाई गुना ऊँचा है। मंगल के दो छोटे चाँद भी हैं, फ़ोबोस और डीमोस।' },
      { say: 'मंगल के एक दिन को सोल कहते हैं। यह पृथ्वी के दिन से लगभग 40 मिनट लंबा होता है, और मंगल का एक साल लगभग दो पृथ्वी-सालों के बराबर होता है।' },
      { say: 'एक और क्विज़!',
        quiz: { q: 'मंगल लाल क्यों दिखता है?',
          options: [{ text: 'यह आग की तरह बहुत गरम है' }, { text: 'इसकी धूल में जंग (आयरन ऑक्साइड) है', correct: true }, { text: 'यह लाल पौधों से ढका है' }],
          right: 'बिल्कुल सही! मंगल जंग वाली धूल से ढका है, जिससे पूरा ग्रह लाल दिखता है।',
          wrong: 'अच्छी कोशिश! असल में मंगल ठंडा है। यह लाल इसलिए दिखता है क्योंकि इसकी धूल में जंग है, जिसे आयरन ऑक्साइड कहते हैं।' } },
      { say: 'क्या शानदार सफ़र रहा! चलो, एक आखिरी चुनौती के लिए फिर से पूरे सौरमंडल की ओर उड़ते हैं।' },
    ],
  },
  {
    id: 'quiz', title: 'आखिरी क्विज़', start: 'solar',
    beats: [
      { act: 'overview', say: 'हम वहीं लौट आए जहाँ से शुरू किया था! अब आखिरी क्विज़ का समय है: हमने जो कुछ देखा, उस पर पाँच सवाल। तैयार हो?' },
      { say: 'पहला सवाल!',
        quiz: { q: 'सबसे गरम ग्रह कौन सा है?',
          options: [{ text: 'बुध' }, { text: 'शुक्र', correct: true }, { text: 'मंगल' }],
          right: 'सही जवाब! शुक्र सबसे गरम ग्रह है, लगभग 465 डिग्री, क्योंकि इसके घने बादल कंबल की तरह गर्मी रोक लेते हैं।',
          wrong: 'ऐसा नहीं है! सही जवाब है शुक्र। बुध सूरज के ज़्यादा पास है, लेकिन शुक्र के घने बादल गर्मी रोक लेते हैं, इसलिए यह लगभग 465 डिग्री तक गरम रहता है।' } },
      { say: 'दूसरा सवाल!',
        quiz: { q: 'सबसे बड़ा ग्रह कौन सा है?',
          options: [{ text: 'शनि' }, { text: 'बृहस्पति', correct: true }, { text: 'नेप्च्यून' }],
          right: 'बिल्कुल सही! बृहस्पति इतना बड़ा है कि इसके अंदर 1300 से भी ज़्यादा पृथ्वियाँ समा सकती हैं।',
          wrong: 'अच्छी कोशिश! सबसे बड़ा ग्रह बृहस्पति है। इसके अंदर 1300 से भी ज़्यादा पृथ्वियाँ समा सकती हैं।' } },
      { say: 'तीसरा सवाल!',
        quiz: { q: 'चाँद के दक्षिणी ध्रुव के पास उतरने वाला पहला मिशन कौन सा था?',
          options: [{ text: 'मंगलयान' }, { text: 'चंद्रयान-1' }, { text: 'चंद्रयान-3', correct: true }],
          right: 'शाबाश! 2023 में भारत का चंद्रयान-3 चाँद के दक्षिणी ध्रुव के पास उतरने वाला पहला मिशन बना।',
          wrong: 'ऐसा नहीं है! सही जवाब है चंद्रयान-3, जो 2023 में चाँद के दक्षिणी ध्रुव के पास उतरा।' } },
      { say: 'चौथा सवाल!',
        quiz: { q: 'मंगल के एक दिन को क्या कहते हैं?',
          options: [{ text: 'सोल', correct: true }, { text: 'चंद्रदिन' }, { text: 'रोवर' }],
          right: 'सही! मंगल का एक दिन, यानी सोल, पृथ्वी के दिन से लगभग 40 मिनट लंबा होता है।',
          wrong: 'ऐसा नहीं है! मंगल के एक दिन को सोल कहते हैं। यह पृथ्वी के दिन से लगभग 40 मिनट लंबा होता है।' } },
      { say: 'आखिरी सवाल!',
        quiz: { q: 'चाँद का गुरुत्वाकर्षण पृथ्वी की तुलना में कितना है?',
          options: [{ text: 'लगभग छठा हिस्सा', correct: true }, { text: 'लगभग आधा' }, { text: 'दोगुना' }],
          right: 'बहुत बढ़िया! चाँद का गुरुत्वाकर्षण पृथ्वी का सिर्फ छठा हिस्सा है, इसलिए वहाँ तुम बहुत हल्का महसूस करोगे।',
          wrong: 'ऐसा नहीं है! चाँद का गुरुत्वाकर्षण पृथ्वी का सिर्फ छठा हिस्सा है। जिसका वज़न यहाँ 36 किलो है, उसे चाँद पर सिर्फ 6 किलो जैसा महसूस होगा।' } },
      { say: 'मिशन पूरा हुआ, खोजी दोस्त! तुमने सूरज से चाँद और मंगल तक की यात्रा कर ली। खोज जारी रखो। कौन जाने, एक दिन तुम खुद मंगल पर चलो!' },
    ],
  },
];

// ------------------------------------------------------------------ Bengali
const bn = [
  {
    id: 'solar', title: 'আমাদের সৌরজগৎ', start: 'solar', free: true,
    beats: [
      { act: 'overview', say: 'নমস্কার! আমি নোভা, তোমার মহাকাশ গাইড। আজ আমরা সৌরজগতে ঘুরতে যাবো: সূর্য থেকে শুরু করে, প্রতিটি গ্রহের পাশ দিয়ে, চাঁদ আর মঙ্গল পর্যন্ত। তৈরি তো? চলো যাই!' },
      { act: 'focus', arg: 'sun', say: 'এই হলো সূর্য, আমাদের নক্ষত্র। এটা এত বড়ো যে এর ভেতরে প্রায় ১৩ লক্ষ পৃথিবী ধরে যাবে। এর মাধ্যাকর্ষণ প্রতিটি গ্রহকে নিজের চারপাশে একটা পথে ঘোরায়। এই পথকে বলে কক্ষপথ।' },
      { act: 'focus', arg: 'mercury', say: 'বুধ সূর্যের সবচেয়ে কাছের গ্রহ, আর সবচেয়ে ছোটোও। এটা মাত্র ৮৮ দিনে সূর্যকে একবার প্রদক্ষিণ করে। এখানে তাপ ধরে রাখার মতো প্রায় কোনো বাতাস নেই, তাই দিনে তাপমাত্রা প্রায় ৪৩০ ডিগ্রি সেলসিয়াসে পৌঁছায়, আর রাতে নেমে যায় মাইনাস ১৮০ ডিগ্রিতে!' },
      { act: 'focus', arg: 'venus', say: 'শুক্র দ্বিতীয় গ্রহ, কিন্তু সবচেয়ে গরম গ্রহ এটাই, প্রায় ৪৬৫ ডিগ্রি সেলসিয়াস! কার্বন ডাই-অক্সাইডের ঘন মেঘ কম্বলের মতো তাপ আটকে রাখে। শুক্র উল্টো দিকে ঘোরে, তাই সেখানে সূর্য ওঠে পশ্চিম দিকে!' },
      { act: 'focus', arg: 'earth', say: 'আর এই হলো আমাদের বাড়ি: পৃথিবী, তৃতীয় গ্রহ। আমাদের জানা একমাত্র গ্রহ, যেখানে জলের মহাসাগর আছে, আর আছে প্রাণ। পাশের ওই ছোট্ট ধূসর বলটা দেখেছ? ওটা আমাদের চাঁদ, পৃথিবীর তুলনায় নিজের আসল মাপে আঁকা: প্রায় এক চতুর্থাংশ চওড়া।' },
      { act: 'focus', arg: 'mars', say: 'চতুর্থ গ্রহ মঙ্গল, লাল গ্রহ। কৌতূহলটা ধরে রাখো: যাত্রার শেষে আমরা ওখানে নামবো!' },
      { act: 'overview', say: 'বুধ, শুক্র, পৃথিবী আর মঙ্গল পাথুরে গ্রহ। মঙ্গলের পরে আছে গ্রহাণুদের একটা বলয়। তারপর আসে চারটে দৈত্যাকার গ্রহ: বৃহস্পতি, শনি, ইউরেনাস আর নেপচুন, যারা মূলত গ্যাস আর বরফ দিয়ে তৈরি।' },
      { act: 'focus', arg: 'jupiter', say: 'বৃহস্পতি সবচেয়ে বড়ো গ্রহ: এর ভেতরে ১৩০০-রও বেশি পৃথিবী ধরে যাবে। এর বড়ো লাল দাগটা আসলে একটা বিশাল ঝড়, যা পৃথিবীর চেয়েও চওড়া, আর শত শত বছর ধরে চলছে!' },
      { act: 'overview', say: 'এবার তোমার পালা! শনিকে খুঁজে বের করো, সুন্দর বলয়ওয়ালা গ্রহ, আর ওর উপর ক্লিক করো।',
        task: { kind: 'focus', id: 'saturn', hint: 'শনির উপর ক্লিক করো, বলয়ওয়ালা গ্রহ', done: 'দারুণ! শনির বলয় বরফ আর পাথরের কোটি কোটি টুকরো দিয়ে তৈরি। আর একটা মজার কথা: শনি নিজের আকারের তুলনায় এত হালকা যে একটা বিশাল জলের টবে ভেসে থাকতে পারত!' } },
      { act: 'focus', arg: 'uranus', say: 'ইউরেনাস একটা বরফের দৈত্য গ্রহ, যা কাত হয়ে ঘোরে, গড়িয়ে চলা বলের মতো। সেই কারণে এর প্রতিটি মেরুতে প্রায় ৪২ বছর ধরে সূর্যের আলো থাকে, তারপর ৪২ বছর ধরে অন্ধকার!' },
      { act: 'focus', arg: 'neptune', say: 'নেপচুন সবচেয়ে দূরের গ্রহ: সূর্য থেকে পৃথিবীর চেয়ে প্রায় ৩০ গুণ দূরে। এখানে সৌরজগতের সবচেয়ে জোরালো হাওয়া বয়, ঘণ্টায় ২০০০ কিলোমিটারেরও বেশি বেগে। নেপচুনের এক বছর আমাদের ১৬৫ বছরের সমান!' },
      { act: 'overview', say: 'একটা গোপন কথা বলি: এই মানচিত্রে গ্রহগুলোকে আসলের চেয়ে অনেক কাছাকাছি আঁকা হয়েছে। দূরত্বগুলো আসল মাপে আঁকলে গ্রহগুলো এত ছোটো হতো যে দেখাই যেত না!' },
    ],
  },
  {
    id: 'moon', title: 'চাঁদ', start: 'solar',
    beats: [
      { act: 'focus', arg: 'moon', say: 'চলো আমাদের সবচেয়ে কাছের প্রতিবেশী, চাঁদে যাই। চাঁদ প্রায় ৩ লক্ষ ৮৪ হাজার কিলোমিটার দূরে। অ্যাপোলোর মহাকাশচারীদের সেখানে পৌঁছাতে প্রায় তিন দিন লেগেছিল।' },
      { act: 'moon', say: 'এই গোলকটা নাসার লুনার রিকনেসান্স অরবিটারের তোলা আসল ছবি দিয়ে তৈরি। এই মহাকাশযান ২০০৯ সাল থেকে চাঁদকে প্রদক্ষিণ করছে।' },
      { say: 'চাঁদ সবসময় পৃথিবীকে নিজের একই দিক দেখায়, কারণ আমাদের চারপাশে একবার ঘুরতে ঘুরতে এটা নিজের অক্ষেও ঠিক একবার ঘোরে।' },
      { act: 'southPole', say: 'এখন আমরা উড়ে যাচ্ছি চাঁদের দক্ষিণ মেরুর দিকে। এখানকার কিছু গর্ত এত গভীর যে তাদের তলায় কখনো সূর্যের আলো পৌঁছায় না। বিজ্ঞানীরা মনে করেন, ওই অন্ধকার, ঠান্ডা জায়গাগুলোয় বরফ লুকিয়ে আছে।' },
      { say: 'এই গল্পে ভারতও আছে! ২০০৯ সালে ভারতের চন্দ্রযান-১ চাঁদে জলের চিহ্ন খুঁজে পেতে সাহায্য করেছিল। আর ২০২৩ সালে চন্দ্রযান-৩ হলো চাঁদের দক্ষিণ মেরুর কাছে নামা প্রথম অভিযান।' },
      { say: 'বরফ এত জরুরি কেন? বরফ থেকে মহাকাশচারীরা খাওয়ার জল আর শ্বাস নেওয়ার অক্সিজেন পেতে পারেন, এমনকি রকেটের জ্বালানিও তৈরি হতে পারে। তাই নাসার আর্টেমিস অভিযান এই অঞ্চলটা খুঁজে দেখতে চায়।' },
      { act: 'land', arg: 'lola-site06-nobile-rim-1', say: 'চলো নোবিলে গর্তের কিনারায় নামি। এই থ্রি-ডি জমি তৈরি হয়েছে প্রতি পাঁচ মিটার অন্তর নেওয়া লেজারের মাপ দিয়ে।' },
      { say: 'চাঁদে বাতাস নেই, তাই সেখানে হাওয়া বয় না, কোনো শব্দও শোনা যায় না। সেখানকার মাধ্যাকর্ষণ পৃথিবীর মাত্র ছয় ভাগের এক ভাগ। তোমার ওজন এখানে ৩৬ কিলো হলে, চাঁদে নিজেকে মাত্র ৬ কিলোর মতো হালকা লাগবে!' },
      { act: 'moonWalk', say: 'এই রেখাটা চাঁদে হাঁটার একটা পরিকল্পনা। অ্যাপটা দেখে নেয় জমি খুব বেশি খাড়া কিনা, আর মহাকাশচারীর অক্সিজেন পুরো যাত্রায় চলবে কিনা, নিরাপত্তার জন্য কিছুটা বাঁচিয়ে রেখে।' },
      { say: 'ছোট্ট একটা কুইজ!',
        quiz: { q: 'বিজ্ঞানীরা চাঁদের দক্ষিণ মেরু খুঁজে দেখতে চান কেন?',
          options: [{ text: 'ওখানকার অন্ধকার গর্তে বরফ থাকতে পারে', correct: true }, { text: 'এটা চাঁদের সবচেয়ে গরম জায়গা' }, { text: 'এখানে শ্বাস নেওয়ার মতো সবচেয়ে বেশি বাতাস আছে' }],
          right: 'একদম ঠিক! ওই ছায়াঘেরা গর্তের বরফ ভবিষ্যতের অভিযাত্রীদের জল, বাতাস আর জ্বালানি দিতে পারে।',
          wrong: 'হলো না। সঠিক উত্তর হলো বরফ! দক্ষিণ মেরুর অন্ধকার গর্তে বরফ থাকতে পারে, যা থেকে অভিযাত্রীরা জল, বাতাস আর জ্বালানি পেতে পারেন।' } },
    ],
  },
  {
    id: 'mars', title: 'মঙ্গল, লাল গ্রহ', start: 'any',
    beats: [
      { act: 'mars', say: 'পরের গন্তব্য: মঙ্গল, লাল গ্রহ। মঙ্গলকে লাল দেখায় কারণ এর ধুলোয় আছে আয়রন অক্সাইড। মানে মরচে!' },
      { act: 'marsLook', say: 'এই হলো জেজেরো ক্রেটার। শত শত কোটি বছর আগে এখানে একটা নদী এসে একটা হ্রদে মিশত, আর রেখে গেছে এই পাখার মতো ব-দ্বীপ।' },
      { say: '২০২১ সালের ফেব্রুয়ারিতে নাসার পারসিভিয়ারেন্স রোভার এই ক্রেটারেই নেমেছিল। এটা প্রাচীন প্রাণের চিহ্ন খুঁজছে, আর পাথরের এমন নমুনা জোগাড় করছে যা একদিন পৃথিবীতে ফিরিয়ে আনা হতে পারে।' },
      { say: 'ভারতও মঙ্গলে পৌঁছেছে! ২০১৪ সালে ভারতের মঙ্গলযান হলো প্রথম অভিযান, যা কোনো দেশের প্রথম চেষ্টাতেই মঙ্গলের কক্ষপথে পৌঁছেছিল।' },
      { say: 'মঙ্গলে আছে অলিম্পাস মন্স, সৌরজগতের সবচেয়ে উঁচু আগ্নেয়গিরি: মাউন্ট এভারেস্টের প্রায় আড়াই গুণ উঁচু। মঙ্গলের দুটো ছোট্ট চাঁদও আছে, ফোবোস আর ডিমোস।' },
      { say: 'মঙ্গলের এক দিনকে বলে সল। এটা পৃথিবীর দিনের চেয়ে প্রায় ৪০ মিনিট লম্বা, আর মঙ্গলের এক বছর প্রায় দুই পৃথিবী-বছরের সমান।' },
      { say: 'আরও একটা কুইজ!',
        quiz: { q: 'মঙ্গলকে লাল দেখায় কেন?',
          options: [{ text: 'এটা আগুনের মতো খুব গরম' }, { text: 'এর ধুলোয় মরচে (আয়রন অক্সাইড) আছে', correct: true }, { text: 'এটা লাল গাছপালায় ঢাকা' }],
          right: 'ঠিক বলেছ! মঙ্গল মরচে-ধরা ধুলোয় ঢাকা, তাই পুরো গ্রহটা লাল দেখায়।',
          wrong: 'ভালো চেষ্টা! আসলে মঙ্গল ঠান্ডা। একে লাল দেখায় কারণ এর ধুলোয় মরচে আছে, যাকে বলে আয়রন অক্সাইড।' } },
      { say: 'কী দারুণ যাত্রা হলো! চলো, শেষ একটা চ্যালেঞ্জের জন্য আবার পুরো সৌরজগতের দিকে উড়ে যাই।' },
    ],
  },
  {
    id: 'quiz', title: 'শেষ কুইজ', start: 'solar',
    beats: [
      { act: 'overview', say: 'আমরা যেখান থেকে শুরু করেছিলাম, সেখানেই ফিরে এসেছি! এবার শেষ কুইজের পালা: আমরা যা যা দেখলাম, তা নিয়ে পাঁচটা প্রশ্ন। তৈরি তো?' },
      { say: 'প্রথম প্রশ্ন!',
        quiz: { q: 'সবচেয়ে গরম গ্রহ কোনটা?',
          options: [{ text: 'বুধ' }, { text: 'শুক্র', correct: true }, { text: 'মঙ্গল' }],
          right: 'একদম ঠিক! শুক্র সবচেয়ে গরম গ্রহ, প্রায় ৪৬৫ ডিগ্রি, কারণ এর ঘন মেঘ কম্বলের মতো তাপ আটকে রাখে।',
          wrong: 'হলো না! উত্তর হলো শুক্র। বুধ সূর্যের বেশি কাছে, কিন্তু শুক্রের ঘন মেঘ তাপ আটকে রাখে, তাই এটা প্রায় ৪৬৫ ডিগ্রি গরম থাকে।' } },
      { say: 'দ্বিতীয় প্রশ্ন!',
        quiz: { q: 'সবচেয়ে বড়ো গ্রহ কোনটা?',
          options: [{ text: 'শনি' }, { text: 'বৃহস্পতি', correct: true }, { text: 'নেপচুন' }],
          right: 'ঠিক বলেছ! বৃহস্পতি এত বড়ো যে এর ভেতরে ১৩০০-রও বেশি পৃথিবী ধরে যাবে।',
          wrong: 'ভালো চেষ্টা! সবচেয়ে বড়ো গ্রহ হলো বৃহস্পতি। এর ভেতরে ১৩০০-রও বেশি পৃথিবী ধরে যাবে।' } },
      { say: 'তৃতীয় প্রশ্ন!',
        quiz: { q: 'চাঁদের দক্ষিণ মেরুর কাছে প্রথম কোন অভিযান নেমেছিল?',
          options: [{ text: 'মঙ্গলযান' }, { text: 'চন্দ্রযান-১' }, { text: 'চন্দ্রযান-৩', correct: true }],
          right: 'শাবাশ! ২০২৩ সালে ভারতের চন্দ্রযান-৩ হলো চাঁদের দক্ষিণ মেরুর কাছে নামা প্রথম অভিযান।',
          wrong: 'হলো না! উত্তর হলো চন্দ্রযান-৩, যা ২০২৩ সালে চাঁদের দক্ষিণ মেরুর কাছে নেমেছিল।' } },
      { say: 'চতুর্থ প্রশ্ন!',
        quiz: { q: 'মঙ্গলের এক দিনকে কী বলে?',
          options: [{ text: 'সল', correct: true }, { text: 'চন্দ্রদিন' }, { text: 'রোভার' }],
          right: 'ঠিক! মঙ্গলের এক দিন, মানে এক সল, পৃথিবীর দিনের চেয়ে প্রায় ৪০ মিনিট লম্বা।',
          wrong: 'হলো না! মঙ্গলের এক দিনকে বলে সল। এটা পৃথিবীর দিনের চেয়ে প্রায় ৪০ মিনিট লম্বা।' } },
      { say: 'শেষ প্রশ্ন!',
        quiz: { q: 'পৃথিবীর তুলনায় চাঁদের মাধ্যাকর্ষণ কতটা?',
          options: [{ text: 'প্রায় ছয় ভাগের এক ভাগ', correct: true }, { text: 'প্রায় অর্ধেক' }, { text: 'দ্বিগুণ' }],
          right: 'চমৎকার! চাঁদের মাধ্যাকর্ষণ পৃথিবীর মাত্র ছয় ভাগের এক ভাগ, তাই সেখানে নিজেকে অনেক হালকা লাগবে।',
          wrong: 'হলো না! চাঁদের মাধ্যাকর্ষণ পৃথিবীর মাত্র ছয় ভাগের এক ভাগ। এখানে যার ওজন ৩৬ কিলো, চাঁদে তার নিজেকে মাত্র ৬ কিলোর মতো লাগবে।' } },
      { say: 'অভিযান সম্পূর্ণ, খুদে অভিযাত্রী! তুমি সূর্য থেকে চাঁদ আর মঙ্গল পর্যন্ত ঘুরে এলে। খোঁজ চালিয়ে যাও। কে জানে, একদিন হয়তো তুমি নিজেই মঙ্গলে হাঁটবে!' },
    ],
  },
];

export const STORY = { en, hi, bn };

/** Player text in each language. */
export const UI = {
  en: {
    guide: 'NOVA', role: 'your space guide', chapter: 'CHAPTER', language: 'Language', soon: 'soon',
    pause: '❚❚ PAUSE', play: '▶ PLAY', next: 'NEXT ▸', nextTitle: 'Next line', close: 'End story mode',
    voiceOn: 'Voice on', voiceOff: 'Voice off: captions only', hint: 'HINT',
    badge: 'SOLAR EXPLORER BADGE', badgeSub: 'Sun · planets · Moon · Mars · quiz', again: 'PLAY AGAIN', free: 'EXPLORE FREELY',
    done: (s, n) => `Mission complete! You answered ${s} of ${n} questions correctly.`,
    oops: 'Oops, something went wrong on this step. Press NEXT or pick the next chapter.',
    noVoice: 'No English voice on this device, so captions only.',
    seePlans: 'SEE PLANS', replay: 'REPLAY CHAPTER 1', minimise: 'Minimise', expand: 'Expand',
  },
  hi: {
    guide: 'नोवा', role: 'तुम्हारी अंतरिक्ष गाइड', chapter: 'अध्याय', language: 'भाषा', soon: 'जल्द',
    pause: '❚❚ रोको', play: '▶ चलाओ', next: 'आगे ▸', nextTitle: 'अगली लाइन', close: 'कहानी बंद करो',
    voiceOn: 'आवाज़ चालू', voiceOff: 'आवाज़ बंद: सिर्फ कैप्शन', hint: 'संकेत',
    badge: 'सौर खोजी बैज', badgeSub: 'सूरज · ग्रह · चाँद · मंगल · क्विज़', again: 'फिर से खेलो', free: 'खुद खोजो',
    done: (s, n) => `मिशन पूरा! सही जवाब: ${n} में से ${s}।`,
    oops: 'उफ़, इस कदम में कुछ गड़बड़ हो गई। आगे दबाओ, या अगला अध्याय चुनो।',
    noVoice: 'इस डिवाइस पर हिंदी आवाज़ नहीं मिली, इसलिए सिर्फ कैप्शन। Chrome या Edge में हिंदी आवाज़ मिलती है।',
    seePlans: 'प्लान देखो', replay: 'अध्याय 1 फिर से', minimise: 'छोटा करो', expand: 'बड़ा करो',
  },
  bn: {
    guide: 'নোভা', role: 'তোমার মহাকাশ গাইড', chapter: 'অধ্যায়', language: 'ভাষা', soon: 'শীঘ্রই',
    pause: '❚❚ থামাও', play: '▶ চালাও', next: 'পরের ▸', nextTitle: 'পরের লাইন', close: 'গল্প বন্ধ করো',
    voiceOn: 'আওয়াজ চালু', voiceOff: 'আওয়াজ বন্ধ: শুধু ক্যাপশন', hint: 'সংকেত',
    badge: 'সৌর অভিযাত্রী ব্যাজ', badgeSub: 'সূর্য · গ্রহ · চাঁদ · মঙ্গল · কুইজ', again: 'আবার খেলো', free: 'নিজে ঘুরে দেখো',
    done: (s, n) => `অভিযান সম্পূর্ণ! সঠিক উত্তর: ${n}-এর মধ্যে ${s}।`,
    oops: 'উফ, এই ধাপে কিছু গোলমাল হয়েছে। পরের চাপো, বা পরের অধ্যায় বেছে নাও।',
    noVoice: 'এই ডিভাইসে বাংলা আওয়াজ পাওয়া যায়নি, তাই শুধু ক্যাপশন। Microsoft Edge-এ বাংলা আওয়াজ পাওয়া যায়।',
    seePlans: 'প্ল্যান দেখো', replay: 'অধ্যায় ১ আবার', minimise: 'ছোটো করো', expand: 'বড়ো করো',
  },
};

/** Lines shown while a chapter is locked (plan preview). */
export const LOCKED = {
  en: {
    say: 'That was chapter one! The full journey to the Moon and Mars is part of the Institutional plan for schools.',
    title: 'The full story is for schools',
    text: 'Chapters 2 to 4 (the Moon, Mars and the final quiz) come with the Institutional plan. To try them in this demo, set the local preview plan to Institutional in Mission Ops › Plan & usage.',
  },
  hi: {
    say: 'यह था पहला अध्याय! चाँद और मंगल की पूरी यात्रा स्कूलों के इंस्टिट्यूशनल प्लान का हिस्सा है।',
    title: 'पूरी कहानी स्कूलों के लिए है',
    text: 'अध्याय 2 से 4 (चाँद, मंगल और आखिरी क्विज़) इंस्टिट्यूशनल प्लान में मिलते हैं। इस डेमो में आज़माने के लिए Mission Ops › Plan & usage में लोकल प्रीव्यू प्लान को Institutional पर सेट करो।',
  },
  bn: {
    say: 'এটা ছিল প্রথম অধ্যায়! চাঁদ আর মঙ্গলের পুরো যাত্রা স্কুলগুলোর জন্য ইনস্টিটিউশনাল প্ল্যানের অংশ।',
    title: 'পুরো গল্পটা স্কুলগুলোর জন্য',
    text: 'অধ্যায় ২ থেকে ৪ (চাঁদ, মঙ্গল আর শেষ কুইজ) ইনস্টিটিউশনাল প্ল্যানে পাওয়া যায়। এই ডেমোতে চালিয়ে দেখতে Mission Ops › Plan & usage-এ লোকাল প্রিভিউ প্ল্যান Institutional করে দাও।',
  },
};
