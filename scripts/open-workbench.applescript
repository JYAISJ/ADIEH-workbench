try
	do shell script "/bin/bash '/Users/junyaoxu/Public/JYAI/scripts/open-workbench.sh'"
on error errMsg
	display dialog "ADIEH工作台启动失败：" & errMsg buttons {"好"} default button 1 with icon stop
end try
