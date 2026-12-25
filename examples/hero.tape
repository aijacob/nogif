# The demo at the top of the README.
# Every command here really runs, in the pretend project next door.
@title old-port-site
@size 68x17
@output ../assets/hero.svg
@cwd site

@caption nogif runs your real commands and draws the terminal
$ npm test
@highlight 29 passed
@pause 2.6

@caption The result is an SVG: sharp at any size, small enough to commit
$ npm run build
@highlight 14.2 kB
@pause 3
