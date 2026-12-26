import type { Campus } from "../types/api";

const files = import.meta.glob<string>("../assets/photos/*.webp", { eager: true, query: "?url", import: "default" });
const file = (name: string) => files[`../assets/photos/${name}.webp`]!;

const BY = { name: "CC BY 2.0", url: "https://creativecommons.org/licenses/by/2.0/" };
const BY_SA = { name: "CC BY-SA 4.0", url: "https://creativecommons.org/licenses/by-sa/4.0/" };
const CC0 = { name: "CC0", url: "https://creativecommons.org/publicdomain/zero/1.0/" };
const commons = (page: string) => `https://commons.wikimedia.org/wiki/File:${page}`;

export interface Photo {
  /** What the photo shows. Also its text alternative. */
  shows: string;
  small: string;
  large: string;
  author: string;
  license: { name: string; url: string };
  source: string;
}

const photo = (id: string, shows: string, author: string, license: Photo["license"], source: string): Photo => ({
  shows, author, license, source,
  small: file(`${id}-600`),
  large: file(`${id}-1200`),
});

export const HERO: Photo = {
  shows: "Rowhouses in Back Bay, Boston",
  small: file("hero-900"),
  large: file("hero-1920"),
  author: "Rick Berk",
  license: BY,
  source: commons("Boston_backbay_brownstones.jpg"),
};

/** The supported campuses, in the order the homepage shows them. A test checks them against the server's list. */
export const CAMPUSES: (Pick<Campus, "id" | "university_name" | "campus_name" | "city" | "state"> & {
  /** What students call it. */
  name: string;
  photo: Photo;
  /** The sample data has homes near it. */
  demo: boolean;
})[] = [
  {
    id: "nyu-washington-square", name: "NYU Washington Square", university_name: "New York University", campus_name: "Washington Square",
    city: "New York", state: "NY", demo: true,
    photo: photo("nyu-washington-square", "Washington Square Park and its arch", "Boss Tweed", BY, "https://www.flickr.com/photos/39027316@N00/4819275780"),
  },
  {
    id: "northeastern-boston", name: "Northeastern Boston", university_name: "Northeastern University", campus_name: "Boston",
    city: "Boston", state: "MA", demo: true,
    photo: photo("northeastern-boston", "Krentzman Quad", "Edward Orde", BY_SA, commons("Krentzman_Quad,_Northeastern_University.jpg")),
  },
  {
    id: "uconn-storrs", name: "UConn Storrs", university_name: "University of Connecticut", campus_name: "Storrs",
    city: "Storrs", state: "CT", demo: true,
    photo: photo("uconn-storrs", "The Storrs campus from above", "Daderot", CC0, commons("Campus_view_-_University_of_Connecticut_-_DSC09948.JPG")),
  },
  {
    id: "nyu-tandon", name: "NYU Tandon", university_name: "New York University", campus_name: "Tandon School of Engineering",
    city: "Brooklyn", state: "NY", demo: true,
    photo: photo("nyu-tandon", "Bern Dibner Library", "ajay_suresh", BY, "https://www.flickr.com/photos/83136374@N05/48228034691"),
  },
  {
    id: "uconn-hartford", name: "UConn Hartford", university_name: "University of Connecticut", campus_name: "Hartford",
    city: "Hartford", state: "CT", demo: true,
    photo: photo("uconn-hartford", "The Hartford Times Building", "Kenneth C. Zirkel", BY_SA, commons("Hartford_Times_Building_Connecticut.jpg")),
  },
  {
    id: "northeastern-oakland", name: "Northeastern Oakland", university_name: "Northeastern University", campus_name: "Oakland",
    city: "Oakland", state: "CA", demo: false,
    photo: photo("northeastern-oakland", "Mills Hall", "bormang2", BY, "https://www.flickr.com/photos/90062259@N00/11415247824"),
  },
  {
    id: "uconn-stamford", name: "UConn Stamford", university_name: "University of Connecticut", campus_name: "Stamford",
    city: "Stamford", state: "CT", demo: false,
    photo: photo("uconn-stamford", "Downtown Stamford", "WikileaksIntern", CC0, commons("2024.04_Stamford-103.jpg")),
  },
];
