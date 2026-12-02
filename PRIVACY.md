# Scene Dial: privacy

Scene Dial is an app for the BUSY Bar that switches the lights of your home through your Philips Hue bridge. It
has no account, no analytics and no server of its own.

## What leaves your home network

Only one thing, and only when you ask for it: finding the bridge (OK on the Set up screen) sends one request to the bridge
maker's public search service, discovery.meethue.com. The request carries no data from the app. Like every
request on the internet, it shows the service your network's public address; the service answers with the
bridges it knows at that address. This request is sent only when you press OK on the Set up screen. Type your
bridge's address into the app's **Bridge address** setting, and the app never contacts the search service.

## What stays on your home network

Everything else goes only between the BUSY Bar and your bridge: reading your rooms, scenes and lights, and
switching them. The bridge's address and the key the bridge gives the app when you press its button are kept on
the BUSY Bar, in the app's own storage, and are sent only to your bridge.

## What is stored

On the BUSY Bar: your bridge's address and key, the room and scenes you last chose, and whether the first-launch
hints were shown. Nothing is stored anywhere else, and nothing is sent to the app's author or to any other
service.

To remove it all, remove the app from the BUSY Bar.

## Questions

Open an issue in this app's repository: https://github.com/DeepShift-Dev/busybar-scene-dial/issues
