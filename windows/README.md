# Status for Windows
1. Download and unzip the status-light.zip file containing
   - _config.bat (the light's serial port)
   - red.bat (do not disturb)
   - green.bat (available)
   - blue.bat (in a meeting)
   - purple.bat (away)
   - yellow.bat
   - red-blue.bat (police)
   - party.bat
2. Find the serial port of the LED
    - Open terminal (`⊞ + R`, type `cmd` and press `Enter`) and run `mode` to return the serial ports
    - Scroll until you see `Status for device COM##:`. This is the USB!
    - Copy the port name, for example `COM5`
    - Open `_config.bat` in Notepad or similar and replace `COM##` with your port. The other files read it from there.
3. Double click any batch file to see the status light change
