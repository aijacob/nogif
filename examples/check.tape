# Shows "nogif check" catching a demo that has gone out of date.
# The hidden steps build a small folder with one fresh and one stale demo.
@title old-port-site
@size 76xauto
@output ../assets/check.svg
@replace "node ../../bin/nogif.js" "npx nogif"

@hide
$ node site/tools/stale.js
@cwd .work
@show

@caption A flag was renamed. The picture in the README still shows the old one.
$ node ../../bin/nogif.js check
@highlight /--target/
@pause 3.5

@caption One command redoes every demo that is out of date
$ node ../../bin/nogif.js check --update
@pause 2.5

@hide
@cwd .
$ node site/tools/stale.js --clean
