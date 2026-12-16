import type { EraPhoto } from './types';

/**
 * Period photos the characters can share, all public domain (two are CC0) and
 * taken from Wikimedia Commons. The files are in assets/era-photos/<era>/<id>.jpg,
 * at most 960px across, with their metadata stripped.
 *
 * Captions describe the photo the way someone at the time would, because the
 * model reads them and they're the image's alt text. Two kinds: news and
 * history (what everyone's talking about), and candid snapshots of everyday
 * life (beaches, streets, kids playing, people at work and play). The candid
 * ones come from public archives; no close-up portraits of private people, and
 * nothing that would embarrass the people in them. No photo is dated after its
 * era's date.
 */
const commons = (who: string) => `Photo: ${who}. Public domain, via Wikimedia Commons.`;
const documerica = (who: string) => commons(`${who} for the EPA's Documerica project`);

export const ERA_PHOTOS: Record<string, EraPhoto[]> = {
  '1920s': [
    {
      id: 'soda-fountain',
      caption: 'The lunch counter and soda fountain at a Kresge five-and-dime, with ten-cent sandwiches and a long marble counter',
      credit: commons('unknown photographer'),
    },
    {
      id: 'radio-night',
      caption: 'A farm family sitting around the radio set in their front room of an evening',
      credit: commons('U.S. Department of Agriculture'),
    },
    {
      id: 'spirit-of-st-louis',
      caption: "Lindbergh's plane, the Spirit of St. Louis, on show this June after his flight to Paris",
      credit: commons('National Photo Company'),
    },
    {
      id: 'main-street',
      caption: 'A main street on parade day, with Model T Fords parked nose-in all along the curb',
      credit: commons('George Edward Anderson'),
    },
    {
      id: 'jazz-band',
      caption: 'A seven-piece jazz band really going at it on a dance hall stage',
      credit: commons('State Library of Queensland'),
    },
    {
      id: 'charleston-lessons',
      caption:
        "Players from Washington's pro basketball team, the Palace Club, gathered round a piano for Charleston lessons",
      credit: commons('National Photo Company'),
    },
    {
      id: 'ruth-gehrig',
      caption: 'Babe Ruth and Lou Gehrig in their Yankees uniforms on a visit to West Point this May',
      credit: commons('U.S. Military Academy'),
    },
    {
      id: 'lindbergh-crowd',
      caption: 'The enormous crowd packed onto the Washington Monument grounds this June to welcome Lindbergh home',
      credit: commons('National Photo Company'),
    },
    {
      id: 'liquor-sewer',
      caption:
        'Prohibition agents pouring a barrel of seized liquor down a sewer in New York after a raid, with a police commissioner looking on',
      credit: commons('unknown photographer, Library of Congress'),
    },
    {
      id: 'flood-camp',
      caption:
        "Rows and rows of tents at a refugee camp in Vicksburg, Mississippi, for families driven out by this spring's flood",
      credit: commons('NOAA archives'),
    },
    {
      id: 'it-ad',
      caption: `The ad for Clara Bow's picture "It", bragging that it's a hit everywhere`,
      credit: commons('Paramount Pictures ad in Variety'),
    },
    {
      id: 'hoops',
      caption: 'Three boys racing their hoops down a city sidewalk',
      credit: commons('unknown photographer'),
    },
  ],
  '1950s': [
    {
      id: 'diner',
      caption: 'A shiny stainless-steel diner with red stripes down the side',
      credit: commons('unknown photographer'),
    },
    {
      id: 'drive-in',
      caption:
        "The newspaper ad for the Airport Drive-In: River of No Return with Robert Mitchum and Marilyn Monroe, plus Van Heflin in The Raid, kiddies free",
      credit: commons('newspaper scan'),
    },
    {
      id: 'tv-store',
      caption: 'A postcard of an appliance store built to look like a giant TV set, selling RCA Victor televisions',
      credit: commons('Tichnor Brothers postcard'),
    },
    {
      id: 'chevrolet',
      caption: "A matchbook from the Chevrolet dealer advertising the new 1956 Task-Force trucks",
      credit: commons('matchbook scan'),
    },
    {
      id: 'disneyland',
      caption: "Kids running across the drawbridge into Sleeping Beauty Castle on Disneyland's opening day last July",
      credit: commons('unknown photographer'),
    },
    {
      id: 'elvis-album',
      caption: "The cover of Elvis Presley's first album, with Elvis mid-holler, banging on his guitar",
      credit: commons('RCA Victor album cover'),
    },
    {
      id: 'rosa-parks',
      caption:
        'Rosa Parks arriving at the courthouse in Montgomery this February, when she and the other boycott leaders were charged',
      credit: commons('Associated Press'),
    },
    {
      id: 'sock-hop',
      caption: 'Two couples slow dancing at a high school dance in Tallahassee this April',
      credit: commons('State Archives of Florida'),
    },
    {
      id: 'althea-gibson',
      caption:
        'Althea Gibson, the tennis star, with her racket. In May she won the French championships, the first Black player to win one of the big titles',
      credit: commons('Fred Palumbo, New York World-Telegram & Sun'),
    },
    {
      id: 'exercise-class',
      caption: "Bonnie Prudden's exercise class in White Plains, New York, everybody in a row doing leg lifts",
      credit: commons('Al Ravenna, New York World-Telegram & Sun'),
    },
    {
      id: 'coney-coaster',
      caption: 'A postcard of the Tornado roller coaster towering over Stillwell Avenue at Coney Island',
      credit: commons('Acacia Card Company postcard'),
    },
  ],
  '1960s': [
    {
      id: 'moonwalk',
      caption: 'The picture of Buzz Aldrin standing on the Moon, with Neil Armstrong and the lander reflected in his gold visor',
      credit: commons('Neil Armstrong, NASA'),
    },
    {
      id: 'launch-crowd',
      caption: 'Cars and people lined up along the road at Cape Kennedy to watch Apollo 11 lift off',
      credit: 'Photo: George C. White. CC0, via Wikimedia Commons.',
    },
    {
      id: 'beach-campers',
      caption: 'Trailers, campers and tents packed onto the beach near the Cape, where folks spent the night to see the launch',
      credit: commons('NASA'),
    },
    {
      id: 'splashdown',
      caption: 'Sailors on the USS Hornet watching the Apollo 11 capsule being hoisted aboard after splashdown',
      credit: commons('U.S. Navy'),
    },
    {
      id: 'vip-launch',
      caption:
        'Former President Johnson and Vice President Agnew in the stands at the Cape, shading their eyes to watch Apollo 11 lift off',
      credit: commons('NASA'),
    },
    {
      id: 'march-on-washington',
      caption:
        'The huge crowd at the March on Washington in 1963, stretching from the Lincoln Memorial all the way to the Washington Monument',
      credit: commons('Warren K. Leffler, U.S. News & World Report'),
    },
    {
      id: 'flower-pentagon',
      caption:
        'A young woman holding out a flower to the military police guarding the Pentagon at the big antiwar march in 1967',
      credit: commons('S.Sgt. Albert R. Simpson, U.S. Department of Defense'),
    },
    {
      id: 'civil-rights-act',
      caption:
        'President Johnson signing the Civil Rights Act of 1968, the fair housing law, a week after Dr. King was killed',
      credit: commons('Warren K. Leffler, U.S. News & World Report'),
    },
    {
      id: 'mlk-memorial',
      caption: 'Speakers at a memorial rally for Dr. King in Central Park the day after he was shot',
      credit: commons('Bernard Gotfryd'),
    },
    {
      id: 'wounded-return',
      caption:
        'Wounded servicemen being carried off an Air Force jet at Andrews Air Force Base after the flight home from Vietnam',
      credit: commons('Warren K. Leffler, U.S. News & World Report'),
    },
    {
      id: 'haight',
      caption:
        'A newspaper clipping about the hippies hanging out on Haight Street in San Francisco, from the spring of 1967',
      credit: commons('Associated Press, in The Greenville News'),
    },
    {
      id: 'suburb',
      caption: 'A street of brand-new houses in a Virginia subdivision, with cars heading home',
      credit: commons("Thomas J. O'Halloran, U.S. News & World Report"),
    },
    {
      id: 'sandcastle',
      caption: 'A family building a sandcastle on a Florida beach under the palm trees',
      credit: commons('State Archives of Florida'),
    },
    {
      id: 'aquatarium',
      caption: 'A dolphin leaping out of the water at the Aquatarium in St. Petersburg Beach, Florida',
      credit: commons('State Archives of Florida'),
    },
  ],
  '1970s': [
    {
      id: 'mars',
      caption: 'The first picture ever taken on the surface of Mars, sent back by the Viking lander last July',
      credit: commons('NASA'),
    },
    {
      id: 'gas-line',
      caption: 'Cars lined up all around a gas station during the gas shortage a few years back',
      credit: documerica('David Falconer'),
    },
    {
      id: 'freeway',
      caption: 'Bumper-to-bumper traffic on the Hollywood Freeway in Los Angeles',
      credit: documerica('Gene Daniels'),
    },
    {
      id: 'beach',
      caption: 'A wide, nearly empty white-sand beach on the Gulf of Mexico in Florida',
      credit: documerica('John Messina'),
    },
    {
      id: 'enterprise-747',
      caption: "NASA's new space shuttle Enterprise riding piggyback on a 747 jumbo jet in its test flights this year",
      credit: commons('NASA'),
    },
    {
      id: 'enterprise-rollout',
      caption:
        "Star Trek's Leonard Nimoy, DeForest Kelley, George Takei, Nichelle Nichols, James Doohan and Walter Koenig, with Gene Roddenberry, at the unveiling of the shuttle Enterprise last September, named after their starship because fans wrote in",
      credit: commons('NASA'),
    },
    {
      id: 'tall-ships',
      caption:
        'The Italian tall ship Amerigo Vespucci in New York Harbor for the Bicentennial sail parade last Fourth of July',
      credit: commons('Harley D. Nygren, NOAA'),
    },
    {
      id: 'roller-rink',
      caption: 'A teenager in red bell-bottoms showing off her moves at a roller rink in New Ulm, Minnesota',
      credit: documerica('Flip Schulke'),
    },
    {
      id: 'polka',
      caption: 'A packed night of polka dancing at the Gibbon Ballroom in Minnesota',
      credit: documerica('Flip Schulke'),
    },
    {
      id: 'wrigley',
      caption: 'A Cubs batter waiting on the pitch at Wrigley Field',
      credit: documerica('John H. White'),
    },
    {
      id: 'hydrant',
      caption: "Teenagers horsing around by an open fire hydrant on a hot summer day on Chicago's South Side",
      credit: documerica('John H. White'),
    },
    {
      id: 'snow-cones',
      caption: "Kids lined up at a sidewalk snow cone stand on a hot day on Chicago's West Side",
      credit: documerica('John H. White'),
    },
    {
      id: 'greased-pig',
      caption: 'Kids chasing a greased pig at a company picnic in Tennessee',
      credit: documerica('Jack Corn'),
    },
  ],
  '1980s': [
    {
      id: 'shuttle-launch',
      caption: 'Photographers on the shore watching the space shuttle Challenger lift off from Florida',
      credit: commons('Otis Imboden, National Geographic Society, for NASA'),
    },
    {
      id: 'statue-of-liberty',
      caption: 'The Statue of Liberty wrapped in scaffolding for her restoration, her torch arm seen through the pipes',
      credit: commons('Jack Boucher, Historic American Engineering Record'),
    },
    {
      id: 'jackson-reagans',
      caption:
        'Michael Jackson in his sequined jacket with President and Mrs. Reagan at the White House last year, kicking off a campaign against drunk driving',
      credit: commons('White House Photo Office'),
    },
    {
      id: 'macintosh',
      caption: 'Steve Jobs posing with the new Apple Macintosh when it came out last year',
      credit: commons('Bernard Gotfryd'),
    },
    {
      id: 'st-helens',
      caption: 'Mount St. Helens blowing its top in Washington State in 1980',
      credit: commons('Austin Post, U.S. Geological Survey'),
    },
    {
      id: 'shuttle-landing',
      caption:
        'Thousands of cars and campers parked on the dry lake bed in California to watch the space shuttle Columbia land after its very first flight in 1981',
      credit: commons('NASA'),
    },
    {
      id: 'torch-relay',
      caption: 'Marines running with the Olympic torch on its way to the Los Angeles Olympics last summer',
      credit: commons('U.S. Marine Corps'),
    },
    {
      id: 'torch-tower',
      caption: 'The Los Angeles Coliseum decked out for the opening ceremony of the Olympics last summer',
      credit: commons('U.S. Air Force'),
    },
    {
      id: 'breakdancing',
      caption:
        'Breakdancers spinning on a sheet of cardboard for a big crowd at the Fourth of July fair under the Arch in St. Louis last summer',
      credit: commons('Jefferson National Expansion Memorial archives'),
    },
    {
      id: 'miami',
      caption: "Miami's brand-new Metrorail train at night, with the downtown skyline behind it",
      credit: 'Photo: Florida Division of Tourism. CC0, via Wikimedia Commons.',
    },
    {
      id: 'bookstore',
      caption: 'College students hanging out on the benches outside a bookstore in Tallahassee',
      credit: commons('Deborah Thomas, State Archives of Florida'),
    },
    {
      id: 'air-show',
      caption: 'Families wandering among the planes at an Air Force open house air show this spring',
      credit: commons('U.S. Department of Defense'),
    },
  ],
  '1990s': [
    {
      id: 'deep-field',
      caption: 'The Hubble Deep Field: a tiny patch of sky full of thousands of galaxies, which NASA put out this January',
      credit: commons('Robert Williams and the Hubble Deep Field Team (STScI), NASA'),
    },
    {
      id: 'shuttle-launch',
      caption: 'The space shuttle Columbia blasting off on its June mission',
      credit: commons('NASA'),
    },
    {
      id: 'olympics',
      caption: 'The packed Olympic Stadium in Atlanta during the pole vault',
      credit: commons('CDC / Dr. Edwin P. Ewing, Jr.'),
    },
    {
      id: 'comet',
      caption: 'Comet Hyakutake streaking across the night sky this spring, the brightest comet in years',
      credit: commons('Bill Ingalls, NASA'),
    },
    {
      id: 'mir',
      caption:
        'The space shuttle Atlantis docked to the Russian space station Mir last summer, the first time a shuttle and Mir linked up',
      credit: commons('the Mir-19 crew, NASA'),
    },
    {
      id: 'hubble-repair',
      caption:
        'Astronauts fixing the Hubble Space Telescope on a spacewalk in 1993, one of them riding the end of the robot arm',
      credit: commons('NASA'),
    },
    {
      id: 'million-man',
      caption: 'Men walking to the Million Man March in Washington last October, one carrying a sign from Philly',
      credit: commons('Gigi Goshko'),
    },
    {
      id: 'northridge',
      caption: 'A collapsed freeway overpass in Los Angeles after the Northridge earthquake in 1994',
      credit: commons('Robert A. Eplett, FEMA'),
    },
    {
      id: 'sandbags',
      caption: "Neighbors and volunteers filling sandbags in Missouri during the Great Flood of '93",
      credit: commons('Andrea Booher, FEMA'),
    },
    {
      id: 'world-cup',
      caption:
        'President and Mrs. Clinton in the stands at Soldier Field in Chicago for the opening game of the World Cup in 1994',
      credit: commons('White House photo, Clinton Presidential Library'),
    },
    {
      id: 'sax-jazz',
      caption: 'President Clinton jamming on the saxophone with jazz musicians at a concert on the White House lawn',
      credit: commons('Sharon Farmer, White House'),
    },
    {
      id: 'socks',
      caption: "Socks, the Clintons' cat, sitting on the White House lawn by a basket of Easter eggs",
      credit: commons('Barbara Kinney, White House'),
    },
  ],
};
