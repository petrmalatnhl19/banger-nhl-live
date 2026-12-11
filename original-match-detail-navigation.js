/* Host-independent navigation contract for the original match detail. */
function createBangerDetailNavigation({history, location, getTab, isRestoring, isHidden}) {
  return Object.freeze({
    open() {
      if (isHidden() && !isRestoring()) {
        history.pushState({bangerTab:getTab()||'dashboard',bangerModal:true},'',location.href);
      }
    },
    close(fromHistory=false) {
      if(!fromHistory&&history.state?.bangerModal)history.back();
    }
  });
}
