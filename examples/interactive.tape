# A program that asks questions. The tape waits for each question,
# then types the answer and presses Enter.
@title old-port-site
@size 62xauto
@output ../assets/interactive.svg
@cwd site

$ node create.js
@wait "Project name:"
@send old-port-site
@key enter
@wait "(y/n)"
@send y
@key enter
@pause 2.5
