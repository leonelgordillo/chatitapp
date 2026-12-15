import type { EraPhoto } from './types';

/**
 * Period photos the characters can share, all public domain (one is CC0) and
 * taken from Wikimedia Commons. The files are in assets/era-photos/<era>/<id>.jpg,
 * resized to 960px with their metadata stripped.
 *
 * Captions describe the photo the way someone at the time would, because the
 * model reads them and they're the image's alt text. Photos of crowds, places,
 * things and news events only: no close-ups of private people.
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
  ],
};
