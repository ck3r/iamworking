; Status light hotkeys for AutoHotkey v2. Needs the iamworking helper installed.
; Ctrl+Alt+1 to 4 set the four main statuses, and Ctrl+Alt+0 turns the light off.
#Requires AutoHotkey v2.0
#SingleInstance Force

SetLight(status) {
    Run(A_ComSpec ' /c iamworking set "' status '"',, "Hide")
}

^!1::SetLight("dnd")
^!2::SetLight("available")
^!3::SetLight("meeting")
^!4::SetLight("away")
^!0::SetLight("off")

; To also keep the local web address running (for a Stream Deck), remove the ; below:
; Run(A_ComSpec " /c iamworking serve",, "Hide")
