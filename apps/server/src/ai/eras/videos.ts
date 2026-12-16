import type { EraVideo } from './types';

/**
 * YouTube videos the characters can share: newsreels, TV broadcasts, records,
 * movie trailers, commercials and home movies. What counts is the content,
 * not the upload: everything in a video is from no later than its era's date,
 * and nothing in it would tell a character what happens next. Each one was
 * checked with YouTube's oEmbed endpoint (it exists and can be embedded) and
 * by its thumbnail; official channels and archives (British Pathé, AP, CBS
 * News, NBC Sports, the artists' own channels) were preferred where they had it.
 *
 * Captions describe the video the way someone at the time would, because the
 * model reads them. Videos come and go on YouTube, so check this list now and
 * then: a video that's gone just shows YouTube's "unavailable" card in the chat.
 */
export const ERA_VIDEOS: Record<string, EraVideo[]> = {
  '1920s': [
    {
      id: 'lindbergh-paris',
      youtubeId: '9EmefmeREcY',
      caption: 'Newsreel of Lindbergh landing at Le Bourget in Paris after flying the Atlantic alone, and the crowds mobbing him at Croydon in London',
      channel: 'Antique Visions',
    },
    {
      id: 'lindbergh-parade',
      youtubeId: 'teQ84Xp72HE',
      caption: 'Newsreel of the ticker-tape parade up Broadway when Lucky Lindy came home to New York in June',
      channel: 'Jack Freudenheim',
    },
    {
      id: 'charleston',
      youtubeId: 'gYUCxYv1RFE',
      caption: 'A Pathé newsreel with a couple showing how to do the Charleston, step by step',
      channel: 'British Pathé',
    },
    {
      id: 'flood',
      youtubeId: 'TuknGchypi0',
      caption: "Newsreel of this spring's Mississippi flood: whole towns under water and families camped out on the levees",
      channel: 'LesPaulDisciple',
    },
    {
      id: 'heebie-jeebies',
      youtubeId: 'gl6c7FFM5Es',
      caption: "Louis Armstrong and His Hot Five's record 'Heebie Jeebies', with Satchmo scat singing",
      channel: 'All That Jazz Don Kaart',
    },
    {
      id: 'beach',
      youtubeId: 'eoP8N5zJGF4',
      caption: 'A Pathé newsreel of bathing beauties and crowds clowning around on the beach',
      channel: 'British Pathé',
    },
    {
      id: 'prohibition',
      youtubeId: 'kbv8rD-zuKA',
      caption: 'Newsreel of dry agents smashing barrels of bootleg liquor and pouring it out',
      channel: 'Kinolibrary',
    },
    {
      id: 'gold-rush',
      youtubeId: '4DLdMa98JdM',
      caption: "Charlie Chaplin doing the dance of the dinner rolls in 'The Gold Rush'",
      channel: 'Charlie Chaplin',
    },
  ],
  '1950s': [
    {
      id: 'elvis-berle',
      youtubeId: '9zuhsfdTYiY',
      caption: "Elvis Presley singing 'Hound Dog' on The Milton Berle Show, the performance everybody's been up in arms about",
      channel: 'Random Chet',
    },
    {
      id: 'elvis-allen',
      youtubeId: 'oim51kUg748',
      caption: "Elvis in a tuxedo singing 'Hound Dog' to a basset hound on The Steve Allen Show this month",
      channel: 'The Elvis Factory',
    },
    {
      id: 'heartbreak-hotel',
      youtubeId: 'e9BLw4W5KU8',
      caption: "Elvis Presley's record 'Heartbreak Hotel'",
      channel: 'ElvisPresleyVEVO',
    },
    {
      id: 'tutti-frutti',
      youtubeId: 'YYTe-La7Ou4',
      caption: "Little Richard's record 'Tutti Frutti'",
      channel: 'Little Richard',
    },
    {
      id: 'duck-and-cover',
      youtubeId: 'IKqXu-5jw60',
      caption: "'Duck and Cover', the civil defense film with Bert the Turtle that they show at school",
      channel: 'Nuclear Vault',
    },
    {
      id: 'disneyland',
      youtubeId: 'wZ0DLK3HZ_o',
      caption: 'Walt Disney opening Disneyland on TV last summer',
      channel: 'ABC10',
    },
    {
      id: 'polio',
      youtubeId: 'FrNQ1ks3y60',
      caption: 'Newsreel of kids lining up for the new Salk polio shots',
      channel: 'CriticalPast',
    },
    {
      id: 'design-for-dreaming',
      youtubeId: 'Y8MfUHhSR3A',
      caption: "'Design for Dreaming', GM's Motorama film with the dream cars and the push-button kitchen of the future",
      channel: 'National Film Preservation Foundation',
    },
  ],
  '1960s': [
    {
      id: 'apollo11-launch',
      youtubeId: '2Y-8wjkX83c',
      caption: 'NASA film of the Saturn V lifting Apollo 11 off the pad',
      channel: 'Charles Atkeison',
    },
    {
      id: 'launch-crowds',
      youtubeId: 'KHn2ZBASQTo',
      caption: 'CBS News showing the crowds jammed along the beaches and roads to watch Apollo 11 go up',
      channel: 'KOIN 6',
    },
    {
      id: 'moon-landing',
      youtubeId: 'bDAunP8T5C0',
      caption: 'Walter Cronkite on CBS the moment the Eagle landed on the Moon',
      channel: 'CBS News',
    },
    {
      id: 'apollo8-genesis',
      youtubeId: 'XEmn0uaQCYc',
      caption: 'The Apollo 8 astronauts reading from Genesis on Christmas Eve, from orbit around the Moon',
      channel: 'AIRBOYD',
    },
    {
      id: 'beatles-sullivan',
      youtubeId: 'It3Cctk6BRs',
      caption: "The Beatles playing 'I Want to Hold Your Hand' on The Ed Sullivan Show back in '64",
      channel: 'The Beatles',
    },
    {
      id: 'i-have-a-dream',
      youtubeId: 'smEqnnklfYs',
      caption: "Dr. King's 'I Have a Dream' speech at the March on Washington in '63",
      channel: 'SullenToys.com',
    },
    {
      id: 'haight',
      youtubeId: 'Yn1Wo6WSNk4',
      caption: 'A British TV report on the hippies of Haight-Ashbury in San Francisco',
      channel: 'Frontline by ITN',
    },
    {
      id: 'honky-tonk-women',
      youtubeId: '61jfm219ArA',
      caption: "The Rolling Stones' new single, 'Honky Tonk Women'",
      channel: 'The Rolling Stones - Topic',
    },
    {
      id: 'year-2525',
      youtubeId: 'l3yDLvp9le0',
      caption: "Zager and Evans, 'In the Year 2525', the number one song right now",
      channel: 'Zager & Evans - Topic',
    },
    {
      id: 'bad-moon-rising',
      youtubeId: 'SuRCxakQt-c',
      caption: "Creedence Clearwater Revival, 'Bad Moon Rising'",
      channel: 'Creedence Clearwater Revival',
    },
  ],
  '1970s': [
    {
      id: 'star-wars',
      youtubeId: 'QdOwxfXmdxw',
      caption: "The trailer for 'Star Wars'",
      channel: 'Nick - The Young Historian',
    },
    {
      id: 'blackout',
      youtubeId: 'tZZQ8vlpCgg',
      caption: "An ABC News special report on this month's big blackout in New York City",
      channel: 'Time Machine',
    },
    {
      id: 'enterprise-rollout',
      youtubeId: 'r1FVoO179E8',
      caption: 'Film of the space shuttle Enterprise rolling out in Palmdale last September',
      channel: 'Shuttlesource',
    },
    {
      id: 'op-sail',
      youtubeId: '5GjiLLVUuO0',
      caption: 'Newsreel of the tall ships sailing into New York Harbor for the Bicentennial last Fourth of July',
      channel: 'AP Archive',
    },
    {
      id: 'carter-walk',
      youtubeId: 'iKvLcQ32xrM',
      caption: 'CBS News: President Carter getting out of the limousine and walking down Pennsylvania Avenue after he was sworn in',
      channel: 'CBS News',
    },
    {
      id: 'smokey-and-the-bandit',
      youtubeId: 'IzMpOvKxXdM',
      caption: "The trailer for 'Smokey and the Bandit' with Burt Reynolds",
      channel: 'Rotten Tomatoes Classic Trailers',
    },
    {
      id: 'i-feel-love',
      youtubeId: 'bHfrdQ8h2Pw',
      caption: "Donna Summer, 'I Feel Love'",
      channel: 'Donna Summer - Topic',
    },
    {
      id: 'dreams',
      youtubeId: 'PgagPdVM7bk',
      caption: "Fleetwood Mac, 'Dreams'",
      channel: 'Fleetwood Mac',
    },
    {
      id: 'dancing-queen',
      youtubeId: 'xFrGuyw1V8s',
      caption: "ABBA, 'Dancing Queen'",
      channel: 'AbbaVEVO',
    },
    {
      id: 'bohemian-rhapsody',
      youtubeId: 'fJ9rUzIMcZQ',
      caption: "Queen, 'Bohemian Rhapsody'",
      channel: 'Queen Official',
    },
  ],
  '1980s': [
    {
      id: 'live-aid',
      youtubeId: 'o-0ygW-B_gI',
      caption: "Queen doing 'Radio Ga Ga' at Live Aid at Wembley, with the whole stadium clapping along",
      channel: 'Live Aid',
    },
    {
      id: 'back-to-the-future',
      youtubeId: 'SiBNhdHvXV0',
      caption: "The trailer for 'Back to the Future'",
      channel: 'TheWorldofTrailers',
    },
    {
      id: 'we-are-the-world',
      youtubeId: 's3wNuru4U0I',
      caption: "The 'We Are the World' video, with everybody from Michael Jackson to Bruce Springsteen in one studio",
      channel: 'Oxygene 80',
    },
    {
      id: 'coke-classic',
      youtubeId: '4bFPscmLBT4',
      caption: 'TV news: Coca-Cola bringing back the old formula as Coca-Cola Classic',
      channel: 'WANE 15 News',
    },
    {
      id: 'wheres-the-beef',
      youtubeId: 'R6_eWWfNB54',
      caption: "The Wendy's 'Where's the beef?' commercial",
      channel: 'BackYardSounds',
    },
    {
      id: 'apple-1984',
      youtubeId: 'ErwS24cBZPc',
      caption: "Apple's '1984' commercial for the Macintosh from the Super Bowl",
      channel: 'Retro Recipes x Commodore',
    },
    {
      id: 'take-on-me',
      youtubeId: 'djV11Xbc914',
      caption: "a-ha's 'Take On Me' video, the one where she gets pulled into the comic book",
      channel: 'a-ha',
    },
    {
      id: 'ghostbusters',
      youtubeId: 'Fe93CLbHjxQ',
      caption: "Ray Parker Jr.'s 'Ghostbusters' video",
      channel: 'RayParkerJuniorVEVO',
    },
    {
      id: 'born-in-the-usa',
      youtubeId: 'EPhWR4d3FJQ',
      caption: "Bruce Springsteen, 'Born in the U.S.A.'",
      channel: 'BruceSpringsteenVEVO',
    },
    {
      id: 'video-killed-the-radio-star',
      youtubeId: 'W8r-tXRLazs',
      caption: "The Buggles, 'Video Killed the Radio Star', the first video MTV ever played",
      channel: 'TheBugglesVEVO',
    },
    {
      id: 'columbia-launch',
      youtubeId: 'j29g_TOJ4Vk',
      caption: "NASA film of the space shuttle Columbia's very first launch in '81",
      channel: 'Charles Atkeison',
    },
    {
      id: 'mall',
      youtubeId: 'W54i8i_sSvM',
      caption: 'Home video of a busy afternoon at the Metro North mall in Kansas City',
      channel: 'Darin Cates',
    },
  ],
  '1990s': [
    {
      id: 'ali-cauldron',
      youtubeId: 'EA-JLOfAyeM',
      caption: 'Muhammad Ali lighting the Olympic cauldron at the opening ceremony in Atlanta',
      channel: 'NBC Sports',
    },
    {
      id: 'kerri-strug',
      youtubeId: 'RAXg078999g',
      caption: 'Kerri Strug landing her second vault on a hurt ankle to help the U.S. women win the team gold',
      channel: 'gymdionne',
    },
    {
      id: 'macarena',
      youtubeId: 'UoUmyY6CQRo',
      caption: "Los del Rio, 'Macarena (Bayside Boys Mix)'",
      channel: 'LosDelRioVEVO',
    },
    {
      id: 'independence-day',
      youtubeId: 'xwyqXHV3SaI',
      caption: "The Super Bowl teaser for 'Independence Day', where the aliens blow up the White House",
      channel: 'Screendollars',
    },
    {
      id: 'twister',
      youtubeId: 'QcczczWYjSs',
      caption: "The trailer for 'Twister'",
      channel: 'Pristine Trailers',
    },
    {
      id: 'toy-story',
      youtubeId: 'lSNIExsptM4',
      caption: "The trailer for 'Toy Story', the first movie made entirely on computers",
      channel: 'Picktzar',
    },
    {
      id: 'windows-95',
      youtubeId: 'wRdl1BjTG7c',
      caption: "Microsoft's 'Start Me Up' commercial for Windows 95",
      channel: 'Kyntteri',
    },
    {
      id: 'what-is-internet',
      youtubeId: 'i7ihhTKjA-c',
      caption: 'The Today Show anchors trying to figure out what the Internet is and how to say the @ sign',
      channel: 'Olivia',
    },
    {
      id: 'friends-theme',
      youtubeId: 'CXnEgbDcITo',
      caption: "The Rembrandts, 'I'll Be There for You', the theme from Friends",
      channel: 'TheRembrandtsVevo',
    },
    {
      id: 'killing-me-softly',
      youtubeId: 'oKOtzIo-uYw',
      caption: "Fugees, 'Killing Me Softly'",
      channel: 'TheFugeesVEVO',
    },
    {
      id: 'wonderwall',
      youtubeId: 'bx1Bh8ZvH84',
      caption: "Oasis, 'Wonderwall'",
      channel: 'OasisVEVO',
    },
    {
      id: 'ironic',
      youtubeId: 'Jne9t8sHpUc',
      caption: "Alanis Morissette, 'Ironic'",
      channel: 'Alanis Morissette',
    },
  ],
};

const byYoutubeId = new Map(
  Object.entries(ERA_VIDEOS).flatMap(([eraId, videos]) => videos.map((video) => [video.youtubeId, { eraId, video }] as const)),
);

export function findEraVideo(eraId: string, videoId: string): EraVideo | undefined {
  return ERA_VIDEOS[eraId]?.find((video) => video.id === videoId);
}

/** Which era video a YouTube message shows, if it's one of ours. */
export function eraVideoByYoutubeId(youtubeId: string | null | undefined): { eraId: string; video: EraVideo } | undefined {
  return youtubeId ? byYoutubeId.get(youtubeId) : undefined;
}
